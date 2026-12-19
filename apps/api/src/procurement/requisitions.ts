import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type RequisitionStatus } from '@prisma/client';
import type { z } from 'zod';
import { Database } from '../infrastructure';
import { canManage, membership } from '../rbac';
import { eligible, openStage, openStages, planApproval } from './approval';
import type { decisionInput, draftInput, requestList } from './input';
import { audit, available, key, managesRecords, match, option, paginate, result } from './records';

type Tx = Prisma.TransactionClient;
type Draft = z.output<typeof draftInput>;
type Filters = z.output<typeof requestList>;
type Actor = Awaited<ReturnType<typeof membership>>;
const names = { department: { select: option }, supplier: { select: option } };
const header = { id: true, requesterId: true, requesterName: true, status: true, revision: true, round: true,
  departmentId: true, supplierId: true, deliveryDate: true, currency: true, total: true, createdAt: true, updatedAt: true };
const summary = { ...header, ...names } satisfies Prisma.RequisitionSelect;
const lineFields = { position: true, itemId: true, name: true, sku: true, unit: true, quantity: true, unitPrice: true, total: true };
const linesSelect = { orderBy: { position: 'asc' }, select: lineFields } satisfies Prisma.RequisitionLineFindManyArgs;
const stageFields = { id: true, position: true, label: true, role: true, scope: true,
  openedAt: true, decision: true, decidedAt: true, decidedByName: true, comment: true } satisfies Prisma.ApprovalStageSelect;
const detail = { ...summary, justification: true, lines: linesSelect, submissions: {
  orderBy: { round: 'desc' }, select: { round: true, submittedAt: true, resolvedAt: true, outcome: true, amount: true,
    snapshot: true, workflow: { select: { version: true } }, stages: { orderBy: { position: 'asc' }, select: stageFields } }
} } satisfies Prisma.RequisitionSelect;
// Keep the full product before rounding once to the stored line scale.
const ExactDecimal = Prisma.Decimal.clone({ precision: 40 });
const editable: RequisitionStatus[] = ['DRAFT', 'CHANGES_REQUESTED'];
const cancellable: RequisitionStatus[] = [...editable, 'PENDING_APPROVAL'];
const decisions = { APPROVE: 'APPROVED', REJECT: 'REJECTED', REQUEST_CHANGES: 'CHANGES_REQUESTED' } as const;

export function visibility(actor: Actor): Prisma.RequisitionWhereInput {
  if (managesRecords(actor.roles)) return {};
  return { OR: [
    { requesterId: actor.userId },
    { submissions: { some: { stages: { some: { decidedBy: actor.userId } } } } },
    { status: 'PENDING_APPROVAL', submissions: { some: { stages: { some: openStages(actor) } } } }
  ] };
}

function assertRevision(request: { revision: number }, revision: number) {
  if (request.revision !== revision) throw new ConflictException('This request changed. Reload it before continuing.');
}


async function quote(tx: Tx, organizationId: string, draft: Draft) {
  await tx.department.findUniqueOrThrow({ where: key(organizationId, draft.departmentId), select: { id: true } });
  await tx.supplier.findUniqueOrThrow({ where: { ...key(organizationId, draft.supplierId), status: 'ACTIVE', archivedAt: null }, select: { id: true } });
  const items = await tx.catalogueItem.findMany({
    where: { organizationId, id: { in: draft.lines.map(line => line.itemId) }, active: true, currency: draft.currency,
      suppliers: { some: { organizationId, supplierId: draft.supplierId } } },
    select: { id: true, name: true, sku: true, unit: true }
  });
  const byId = new Map(items.map(item => [item.id, item]));
  const lines = draft.lines.map(({ itemId, quantity, unitPrice }, position) => {
    const item = byId.get(itemId);
    if (!item) throw new BadRequestException('Every line must use an active item from the selected supplier in the request currency.');
    const total = new ExactDecimal(quantity).times(unitPrice).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
    return { itemId, position, quantity, unitPrice, total, name: item.name, sku: item.sku, unit: item.unit };
  });
  const total = lines.reduce((sum, line) => sum.plus(line.total), new ExactDecimal(0));
  return { lines, total };
}

function writeLines(tx: Tx, organizationId: string, requisitionId: string, lines: Awaited<ReturnType<typeof quote>>['lines']) {
  return tx.requisitionLine.createMany({ data: lines.map(line => ({ ...line, organizationId, requisitionId })) });
}

function assertDepartment(actor: Actor, departmentId: string) {
  if (!canManage(actor.roles) && actor.departmentId !== departmentId) {
    throw new ForbiddenException('You can request purchases for your assigned department.');
  }
}

@Injectable()
export class Requisitions {
  constructor(private readonly db: Database) {}

  list(organizationId: string, actorId: string, query: Filters, inbox = false) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      const access: Prisma.RequisitionWhereInput = inbox
        ? { requesterId: { not: actorId }, status: 'PENDING_APPROVAL', submissions: { some: { stages: { some: openStages(actor) } } } }
        : visibility(actor);
      const where: Prisma.RequisitionWhereInput = { organizationId, AND: [access, {
        status: query.status,
        OR: query.search ? [{ supplier: { name: match(query.search) } }, { justification: match(query.search) },
          { requesterName: match(query.search) }, { id: match(query.search) }] : undefined
      }] };
      const [items, total] = await Promise.all([
        tx.requisition.findMany({ where, select: summary, orderBy: [{ createdAt: query.order }, { id: 'asc' }], ...paginate(query) }),
        tx.requisition.count({ where })
      ]);
      return result(items, total, query);
    });
  }

  get(organizationId: string, actorId: string, id: string) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      const item = await tx.requisition.findFirst({ where: { organizationId, id, ...visibility(actor) }, select: detail });
      if (!item) throw new NotFoundException('Purchase request not found.');
      const current = item.status === 'PENDING_APPROVAL' ? item.submissions[0]?.stages.find(stage => stage.openedAt && !stage.decision) : undefined;
      const own = item.requesterId === actorId;
      return { ...item, permissions: {
        edit: own && editable.includes(item.status), submit: own && editable.includes(item.status),
        cancel: (own || canManage(actor.roles)) && cancellable.includes(item.status),
        decide: current && eligible(actor, current, item) ? current.id : null
      } };
    });
  }

  save(organizationId: string, actorId: string, draft: Draft, edit?: { id: string; revision: number }) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      if (edit) {
        const previous = await tx.requisition.findFirstOrThrow({
          where: { organizationId, id: edit.id, requesterId: actorId }, select: header
        });
        assertRevision(previous, edit.revision);
        if (!editable.includes(previous.status)) throw new ConflictException('This request cannot be edited.');
      }
      assertDepartment(actor, draft.departmentId);
      const { lines, total } = await quote(tx, organizationId, draft);
      const data = { departmentId: draft.departmentId, supplierId: draft.supplierId, currency: draft.currency,
        justification: draft.justification, deliveryDate: draft.deliveryDate, total };
      const request = edit
        ? await tx.requisition.update({ where: key(organizationId, edit.id), data: { ...data, revision: { increment: 1 } }, select: summary })
        : await tx.requisition.create({ data: { ...data, organizationId, requesterId: actorId,
          requesterName: (await tx.user.findUniqueOrThrow({ where: { id: actorId }, select: { name: true } })).name }, select: summary });
      if (edit) await tx.requisitionLine.deleteMany({ where: { organizationId, requisitionId: request.id } });
      await writeLines(tx, organizationId, request.id, lines);
      await audit(tx, organizationId, actorId, 'requisition', request.id, edit ? 'edited' : 'draft_created',
        { revision: request.revision, currency: request.currency, amount: total.toString() });
      return request;
    });
  }

  submit(organizationId: string, actorId: string, id: string, revision: number) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      const request = await tx.requisition.findFirstOrThrow({ where: { organizationId, id, requesterId: actorId },
        select: { ...summary, justification: true, lines: linesSelect } });
      assertRevision(request, revision);
      if (!editable.includes(request.status)) throw new ConflictException('This request cannot be submitted.');
      assertDepartment(actor, request.departmentId);
      await quote(tx, organizationId, { ...request, lines: request.lines.map(line => ({
        ...line, quantity: line.quantity.toString(), unitPrice: line.unitPrice.toString()
      })) });
      if (!request.total.gt(0)) throw new BadRequestException('The request total must be greater than zero.');
      const budget = await tx.departmentBudget.findFirst({ where: { organizationId, departmentId: request.departmentId,
        currency: request.currency, periodStart: { lte: request.deliveryDate }, periodEnd: { gte: request.deliveryDate } },
        select: { id: true, allocated: true, reserved: true, committed: true, spent: true } });
      if (!budget) throw new ConflictException('No department budget covers the delivery date and currency.');
      if (available(budget).lt(request.total)) throw new ConflictException('Insufficient available budget for this request.');
      const workflow = await planApproval(tx, organizationId, request);
      const round = request.round + 1;
      const { department, supplier, justification, deliveryDate, currency, lines } = request;
      const snapshot = { department, supplier, justification, deliveryDate: deliveryDate.toISOString(), currency,
        lines: lines.map(line => ({ ...line, quantity: line.quantity.toString(), unitPrice: line.unitPrice.toString(), total: line.total.toString() })) };
      const scope = { organizationId, requisitionId: id, round };
      await tx.requisition.update({ where: key(organizationId, id), data: { status: 'SUBMITTED', round }, select: { id: true } });
      await tx.approvalRun.create({ data: { ...scope, workflowId: workflow.id, budgetId: budget.id, amount: request.total, snapshot }, select: { round: true } });
      await tx.approvalStage.createMany({ data: workflow.rules.map(rule => ({ ...scope, ...rule })) });
      const first = await tx.approvalStage.findFirstOrThrow({ where: scope, orderBy: { position: 'asc' }, select: { id: true } });
      await openStage(tx, organizationId, first.id);
      await tx.departmentBudget.update({ where: key(organizationId, budget.id), data: { reserved: { increment: request.total } }, select: { id: true } });
      const financial = { requisitionId: id, round, amount: request.total.toString(), currency };
      await audit(tx, organizationId, actorId, 'budget', budget.id, 'reserved', financial);
      await audit(tx, organizationId, actorId, 'requisition', id, 'submitted', { round, workflowVersion: workflow.version }, undefined,
        { before: { status: request.status }, after: { status: 'SUBMITTED' } });
      await audit(tx, organizationId, actorId, 'requisition', id, 'pending_approval', { round }, { requesterId: actorId, stageId: first.id },
        { before: { status: 'SUBMITTED' }, after: { status: 'PENDING_APPROVAL' } });
      return tx.requisition.update({ where: key(organizationId, id), data: { status: 'PENDING_APPROVAL', revision: { increment: 1 } }, select: summary });
    });
  }

  cancel(organizationId: string, actorId: string, id: string, revision: number) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      const request = await tx.requisition.findFirstOrThrow({ where: { organizationId, id,
        requesterId: canManage(actor.roles) ? undefined : actorId }, select: header });
      assertRevision(request, revision);
      if (!cancellable.includes(request.status)) throw new ConflictException('This request cannot be cancelled.');
      if (request.status === 'PENDING_APPROVAL') await this.resolve(tx, organizationId, actorId, request, 'CANCELLED');
      await audit(tx, organizationId, actorId, 'requisition', id, 'cancelled', { round: request.round }, { requesterId: request.requesterId },
        { before: { status: request.status }, after: { status: 'CANCELLED' } });
      return tx.requisition.update({ where: key(organizationId, id), data: { status: 'CANCELLED', revision: { increment: 1 } }, select: summary });
    });
  }

  decide(organizationId: string, actorId: string, id: string, input: z.output<typeof decisionInput>) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      const request = await tx.requisition.findFirstOrThrow({ where: { organizationId, id, ...visibility(actor) }, select: header });
      if (request.requesterId === actorId) throw new ForbiddenException('You cannot approve your own request.');
      assertRevision(request, input.revision);
      if (request.status !== 'PENDING_APPROVAL') throw new ConflictException('This request is no longer pending approval.');
      const scope = { organizationId, requisitionId: id, round: request.round };
      const stage = await tx.approvalStage.findFirst({ where: { ...scope, openedAt: { not: null }, decision: null }, select: stageFields });
      if (!stage || stage.id !== input.stageId) throw new ConflictException('This approval stage is no longer current.');
      if (!eligible(actor, stage, request)) throw new ForbiddenException('You are not eligible to decide this approval.');
      const person = await tx.user.findUniqueOrThrow({ where: { id: actorId }, select: { name: true } });
      await tx.approvalStage.update({ where: { ...key(organizationId, stage.id), decision: null }, select: { id: true },
        data: { decision: input.decision, comment: input.comment || null, decidedAt: new Date(), decidedBy: actorId, decidedByName: person.name } });
      const next = input.decision === 'APPROVE' ? await tx.approvalStage.findFirst({
        where: { ...scope, position: { gt: stage.position }, openedAt: null }, orderBy: { position: 'asc' }, select: { id: true }
      }) : null;
      const status = next ? 'PENDING_APPROVAL' : decisions[input.decision];
      if (next) await openStage(tx, organizationId, next.id);
      else await this.resolve(tx, organizationId, actorId, request, status);
      await audit(tx, organizationId, actorId, 'requisition', id, status === 'PENDING_APPROVAL' ? 'stage_approved' : status.toLowerCase(),
        { round: request.round, stageId: stage.id, decision: input.decision }, { requesterId: request.requesterId, stageId: next?.id },
        { before: { status: request.status }, after: { status, decision: input.decision } });
      return tx.requisition.update({ where: key(organizationId, id), data: { status, revision: { increment: 1 } }, select: summary });
    });
  }

  private async resolve(tx: Tx, organizationId: string, actorId: string, request: { id: string; round: number; currency: string }, outcome: RequisitionStatus) {
    const run = await tx.approvalRun.update({
      where: { organizationId_requisitionId_round: { organizationId, requisitionId: request.id, round: request.round }, resolvedAt: null },
      data: { resolvedAt: new Date(), outcome }, select: { amount: true, budgetId: true }
    });
    const approved = outcome === 'APPROVED';
    await tx.departmentBudget.update({ where: key(organizationId, run.budgetId), data: {
      reserved: { decrement: run.amount }, committed: approved ? { increment: run.amount } : undefined
    }, select: { id: true } });
    await audit(tx, organizationId, actorId, 'budget', run.budgetId, approved ? 'committed' : 'released',
      { requisitionId: request.id, round: request.round, currency: request.currency, amount: run.amount.toString() });
  }
}
