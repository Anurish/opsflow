import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type Role } from '@prisma/client';
import type { z } from 'zod';
import { auditSnapshot } from '../analytics/audit-snapshot';
import { correlationId, jobContext } from '../observability/tracing';
import { Database } from '../infrastructure';
import { canManage, membership } from '../rbac';
import type { allocationInput, budgetInput, catalogueInput, catalogueList, listInput, supplierInput, supplierList, workflowInput } from './input';

type Tx = Prisma.TransactionClient;
type Filters = z.output<typeof listInput>;
export const key = (organizationId: string, id: string) => ({ organizationId_id: { organizationId, id } });
export const option = { id: true, name: true } as const;
export const match = (value: string) => ({ contains: value, mode: 'insensitive' as const });
export const paginate = ({ page, limit }: Filters) => ({ skip: (page - 1) * limit, take: limit });
export const result = <T>(items: T[], total: number, { page, limit }: Filters) => ({ items, total, page, limit });
export const managesRecords = (roles: Role[]) => canManage(roles) || roles.includes('PROCUREMENT_OFFICER');
export const managesBudgets = (roles: Role[]) => canManage(roles) || roles.includes('FINANCE_OFFICER');
export const available = (budget: { allocated: Prisma.Decimal; reserved: Prisma.Decimal; committed: Prisma.Decimal; spent: Prisma.Decimal }) =>
  budget.allocated.minus(budget.reserved).minus(budget.committed).minus(budget.spent);

export async function audit(tx: Tx, organizationId: string, actorId: string, entity: string, entityId: string, action: string,
  details: Prisma.InputJsonObject = {}, notification?: { requesterId?: string; stageId?: string; audience?: Role[] },
  snapshots?: { before?: Prisma.InputJsonObject; after?: Prisma.InputJsonObject }) {
  const event = await tx.procurementAudit.create({
    data: { organizationId, actorId, entity, entityId, action, details, correlationId: correlationId(), ...snapshots }, select: { id: true }
  });
  if (notification) await tx.procurementOutbox.create({ data: { organizationId, eventId: event.id, ...notification, ...jobContext() } });
}

const supplierSummary = { ...option, status: true, categories: true, archivedAt: true } satisfies Prisma.SupplierSelect;
const supplierDetail = { ...supplierSummary, taxIdentifier: true, contacts: true, addresses: true, paymentTerms: true } satisfies Prisma.SupplierSelect;
const catalogueFields = { ...option, sku: true, kind: true, category: true, description: true, unit: true, unitPrice: true,
  currency: true, active: true, stockTracked: true, suppliers: { select: { supplier: { select: option } } } } satisfies Prisma.CatalogueItemSelect;
const budgetFields = { id: true, departmentId: true, department: { select: option }, label: true, currency: true,
  periodStart: true, periodEnd: true, allocated: true, committed: true, reserved: true, spent: true } satisfies Prisma.DepartmentBudgetSelect;
const workflowFields = { id: true, departmentId: true, department: { select: option }, currency: true, version: true,
  createdAt: true, rules: { orderBy: { position: 'asc' }, select: { position: true, label: true, role: true, scope: true, minimum: true } }
} satisfies Prisma.ApprovalWorkflowSelect;

@Injectable()
export class ProcurementRecords {
  constructor(private readonly db: Database) {}

  context(organizationId: string, actorId: string) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      const departments = await tx.department.findMany({ where: { organizationId }, orderBy: { name: 'asc' }, select: option });
      return { departments, departmentId: actor.departmentId, managesRecords: managesRecords(actor.roles),
        managesBudgets: managesBudgets(actor.roles), managesWorkflows: canManage(actor.roles) };
    });
  }

  suppliers(organizationId: string, actorId: string, query: z.output<typeof supplierList>) {
    return this.db.transaction(async tx => {
      await membership(tx, organizationId, actorId);
      const where: Prisma.SupplierWhereInput = {
        organizationId, archivedAt: query.archived === 'true' ? { not: null } : null,
        status: query.status, categories: query.category ? { has: query.category } : undefined,
        OR: query.search ? [{ name: match(query.search) }, { categories: { has: query.search } }] : undefined
      };
      const [items, total] = await Promise.all([
        tx.supplier.findMany({ where, select: supplierSummary, orderBy: [{ [query.sort]: query.order }, { id: 'asc' }], ...paginate(query) }),
        tx.supplier.count({ where })
      ]);
      return result(items, total, query);
    });
  }

  supplier(organizationId: string, actorId: string, id: string) {
    return this.db.transaction(async tx => {
      await membership(tx, organizationId, actorId);
      return tx.supplier.findUniqueOrThrow({ where: key(organizationId, id), select: supplierDetail });
    });
  }

  saveSupplier(organizationId: string, actorId: string, input: z.output<typeof supplierInput>, id?: string) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      if (!managesRecords(actor.roles)) throw new ForbiddenException('You cannot manage suppliers.');
      const data = { ...input, nameKey: input.name.normalize('NFKC').toLowerCase(), categories: [...new Set(input.categories)] };
      const previous = id ? await tx.supplier.findUniqueOrThrow({ where: key(organizationId, id), select: { status: true } }) : undefined;
      const supplier = id
        ? await tx.supplier.update({ where: { ...key(organizationId, id), archivedAt: null }, data, select: supplierDetail })
        : await tx.supplier.create({ data: { ...data, organizationId }, select: supplierDetail });
      await audit(tx, organizationId, actorId, 'supplier', supplier.id, id ? 'updated' : 'created', { status: supplier.status }, undefined, { before: previous, after: { status: supplier.status } });
      return supplier;
    });
  }

  archiveSupplier(organizationId: string, actorId: string, id: string) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      if (!managesRecords(actor.roles)) throw new ForbiddenException('You cannot archive suppliers.');
      const supplier = await tx.supplier.findUniqueOrThrow({ where: key(organizationId, id), select: supplierDetail });
      if (supplier.archivedAt) return supplier;
      const archived = await tx.supplier.update({ where: key(organizationId, id),
        data: { archivedAt: new Date(), status: 'INACTIVE' }, select: supplierDetail });
      await audit(tx, organizationId, actorId, 'supplier', id, 'archived', {}, undefined, { before: { status: supplier.status }, after: { status: archived.status, archived: true } });
      return archived;
    });
  }

  catalogue(organizationId: string, actorId: string, query: z.output<typeof catalogueList>) {
    return this.db.transaction(async tx => {
      await membership(tx, organizationId, actorId);
      const where: Prisma.CatalogueItemWhereInput = {
        organizationId, kind: query.kind, active: query.active === undefined ? undefined : query.active === 'true', currency: query.currency,
        stockTracked: query.stockTracked === undefined ? undefined : query.stockTracked === 'true',
        suppliers: query.supplierId ? { some: { organizationId, supplierId: query.supplierId } } : undefined,
        OR: query.search ? [{ name: match(query.search) }, { sku: match(query.search) }, { category: match(query.search) }] : undefined
      };
      const [items, total] = await Promise.all([
        tx.catalogueItem.findMany({ where, select: catalogueFields, orderBy: [{ name: query.order }, { id: 'asc' }], ...paginate(query) }),
        tx.catalogueItem.count({ where })
      ]);
      return result(items, total, query);
    });
  }

  saveCatalogue(organizationId: string, actorId: string, { supplierIds, ...input }: z.output<typeof catalogueInput>, id?: string) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      if (!managesRecords(actor.roles)) throw new ForbiddenException('You cannot manage catalogue items.');
      const suppliers = await tx.supplier.findMany({ where: { organizationId, id: { in: supplierIds }, archivedAt: null }, select: { id: true } });
      if (suppliers.length !== supplierIds.length) throw new NotFoundException('A selected supplier is unavailable.');
      const previous = id ? await tx.catalogueItem.findUniqueOrThrow({ where: key(organizationId, id),
        select: { stockTracked: true, unit: true, kind: true } }) : null;
      if (id && previous?.kind !== input.kind && await tx.purchaseOrderLine.count({ where: { organizationId, itemId: id } })) {
        throw new ConflictException('An ordered catalogue item cannot change between product and service.');
      }
      const stockTracked = input.stockTracked ?? (input.kind === 'PRODUCT' && previous?.stockTracked === true);
      if (stockTracked && input.kind !== 'PRODUCT') throw new ConflictException('Services cannot be tracked as stock.');
      if (id && previous?.stockTracked && (!stockTracked || input.unit !== previous.unit)) {
        const [orders, movements] = await Promise.all([
          tx.purchaseOrderLine.count({ where: { organizationId, itemId: id, stockTracked: true } }),
          tx.stockMovement.count({ where: { organizationId, itemId: id } })
        ]);
        if (orders || movements) throw new ConflictException('This stock item already has order or movement history.');
        if (!stockTracked) await tx.stockBalance.deleteMany({ where: { organizationId, itemId: id } });
      }
      const data = { ...input, stockTracked, sku: input.sku.normalize('NFKC').toUpperCase() };
      const item = id ? await tx.catalogueItem.update({ where: key(organizationId, id), data, select: { id: true } })
        : await tx.catalogueItem.create({ data: { organizationId, ...data }, select: { id: true } });
      await tx.catalogueSupplier.deleteMany({ where: { organizationId, itemId: item.id } });
      await tx.catalogueSupplier.createMany({ data: supplierIds.map(supplierId => ({ organizationId, itemId: item.id, supplierId })) });
      await audit(tx, organizationId, actorId, 'catalogue', item.id, id ? 'updated' : 'created', { active: input.active });
      return tx.catalogueItem.findUniqueOrThrow({ where: key(organizationId, item.id), select: catalogueFields });
    });
  }

  budgets(organizationId: string, actorId: string, query: Filters) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      const where: Prisma.DepartmentBudgetWhereInput = { organizationId,
        departmentId: managesBudgets(actor.roles) ? undefined : actor.departmentId ?? '',
        OR: query.search ? [{ label: match(query.search) }, { department: { name: match(query.search) } }] : undefined };
      const [items, total] = await Promise.all([
        tx.departmentBudget.findMany({ where, select: budgetFields, orderBy: [{ periodStart: query.order }, { id: 'asc' }], ...paginate(query) }),
        tx.departmentBudget.count({ where })
      ]);
      return result(items.map(item => ({ ...item, available: available(item) })), total, query);
    });
  }

  createBudget(organizationId: string, actorId: string, input: z.output<typeof budgetInput>) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      if (!managesBudgets(actor.roles)) throw new ForbiddenException('You cannot manage budgets.');
      await tx.department.findUniqueOrThrow({ where: key(organizationId, input.departmentId), select: { id: true } });
      if (await tx.departmentBudget.findFirst({ where: {
        organizationId, departmentId: input.departmentId, currency: input.currency,
        periodStart: { lte: input.periodEnd }, periodEnd: { gte: input.periodStart }
      }, select: { id: true } })) throw new ConflictException('A budget already covers part of this fiscal period.');
      const item = await tx.departmentBudget.create({ data: { organizationId, ...input }, select: budgetFields });
      await audit(tx, organizationId, actorId, 'budget', item.id, 'created', { allocated: item.allocated.toString() });
      return { ...item, available: available(item) };
    });
  }

  allocate(organizationId: string, actorId: string, id: string, input: z.output<typeof allocationInput>) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      if (!managesBudgets(actor.roles)) throw new ForbiddenException('You cannot manage budgets.');
      const previous = await tx.departmentBudget.findUniqueOrThrow({ where: key(organizationId, id), select: budgetFields });
      if (new Prisma.Decimal(input.allocated).lt(previous.allocated.minus(available(previous)))) {
        throw new ConflictException('Allocation cannot be below reserved, committed and spent funds.');
      }
      const item = await tx.departmentBudget.update({ where: key(organizationId, id), data: input, select: budgetFields });
      await audit(tx, organizationId, actorId, 'budget', id, 'allocation_changed',
        { previous: previous.allocated.toString(), allocated: item.allocated.toString() }, undefined,
        { before: { allocated: previous.allocated.toString() }, after: { allocated: item.allocated.toString() } });
      return { ...item, available: available(item) };
    });
  }

  workflows(organizationId: string, actorId: string, query: Filters) {
    return this.db.transaction(async tx => {
      await membership(tx, organizationId, actorId, true);
      const where: Prisma.ApprovalWorkflowWhereInput = { organizationId,
        department: query.search ? { name: match(query.search) } : undefined };
      const [items, total] = await Promise.all([
        tx.approvalWorkflow.findMany({ where, select: workflowFields,
          orderBy: [{ createdAt: query.order }, { id: 'asc' }], ...paginate(query) }),
        tx.approvalWorkflow.count({ where })
      ]);
      return result(items, total, query);
    });
  }

  publish(organizationId: string, actorId: string, input: z.output<typeof workflowInput>) {
    return this.db.transaction(async tx => {
      await membership(tx, organizationId, actorId, true);
      const { departmentId, currency, rules, expectedVersion } = input;
      await tx.department.findUniqueOrThrow({ where: key(organizationId, departmentId), select: { id: true } });
      const previous = await tx.approvalWorkflow.findFirst({
        where: { organizationId, departmentId, currency }, orderBy: { version: 'desc' }, select: { version: true }
      });
      if ((previous?.version ?? 0) !== expectedVersion) throw new ConflictException('Reload the latest version before publishing.');
      const workflow = await tx.approvalWorkflow.create({ data: { organizationId, departmentId, currency, version: expectedVersion + 1, createdBy: actorId }, select: { id: true, version: true } });
      await tx.approvalRule.createMany({ data: rules.map((stage, position) => ({ ...stage, organizationId, workflowId: workflow.id, position })) });
      await audit(tx, organizationId, actorId, 'workflow', workflow.id, 'published', { departmentId, currency, version: workflow.version });
      return tx.approvalWorkflow.findUniqueOrThrow({ where: key(organizationId, workflow.id), select: workflowFields });
    });
  }

  history(organizationId: string, actorId: string, query: Filters) {
    return this.db.transaction(async tx => {
      await membership(tx, organizationId, actorId, true);
      const where = { organizationId, entity: query.search ? match(query.search) : undefined };
      const [items, total] = await Promise.all([
        tx.procurementAudit.findMany({ where, orderBy: [{ createdAt: query.order }, { id: 'asc' }], ...paginate(query),
          select: { id: true, entity: true, entityId: true, action: true, actorId: true, details: true, createdAt: true } }),
        tx.procurementAudit.count({ where })
      ]);
      return result(items.map(item => ({ ...item, details: auditSnapshot(item.details) })), total, query);
    });
  }
}
