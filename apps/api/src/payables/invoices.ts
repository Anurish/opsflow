import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { Database } from '../infrastructure';
import { canManage, membership } from '../rbac';
import { audit, available, key, match, paginate, result } from '../procurement/records';
import type { listInput } from '../procurement/input';
import { Decimal } from '../purchasing/stock';
import { assertFinance, assertPayables, canApproveInvoices, financeRoles } from './access';
import { today, type actionInput, type invoiceInput, type invoiceList, type policyInput } from './input';
import { claims, matchInvoice, moneyRound, recognized } from './matching';

type Tx = Prisma.TransactionClient;
type Draft = z.output<typeof invoiceInput>;
type Filters = z.output<typeof listInput>;
const header = { id: true, orderId: true, number: true, currency: true, supplierId: true, invoiceDate: true, dueDate: true,
  subtotal: true, tax: true, discount: true, total: true, paid: true, held: true, commitmentUsed: true, status: true,
  revision: true, createdAt: true, approvedAt: true, reviewReason: true,
  order: { select: { number: true, supplierName: true } } } satisfies Prisma.SupplierInvoiceSelect;
const orderLine = { position: true, name: true, sku: true, kind: true, quantity: true, accepted: true, unitPrice: true,
  item: { select: { kind: true } } } satisfies Prisma.PurchaseOrderLineSelect;
const orderDetail = { id: true, number: true, status: true, supplierId: true, supplierName: true, currency: true,
  approval: { select: { budgetId: true } }, lines: { select: orderLine, orderBy: { position: 'asc' } } } satisfies Prisma.PurchaseOrderSelect;
const lineFields = { position: true, quantity: true, unitPrice: true, total: true } satisfies Prisma.SupplierInvoiceLineSelect;
const detail = { ...header, matchReport: true,
  lines: { select: lineFields, orderBy: { position: 'asc' } },
  attachments: { select: { id: true, name: true, size: true, createdAt: true }, orderBy: { createdAt: 'desc' } },
  postings: { select: { kind: true, committedDelta: true, expenditureDelta: true, reason: true, createdAt: true }, orderBy: { createdAt: 'asc' } }
} satisfies Prisma.SupplierInvoiceSelect;
const issuedStatuses = ['ISSUED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED'] as const;
export const editableInvoice = (status: string) => status === 'DRAFT' || status === 'DISPUTED';
export const payableInvoice = (status: string) => status === 'APPROVED' || status === 'PARTIALLY_PAID';
type StoredInvoice = Prisma.SupplierInvoiceGetPayload<{ select: typeof detail }>;

export async function invoiceOrder(tx: Tx, organizationId: string, orderId: string, requireIssued = true) {
  return tx.purchaseOrder.findUniqueOrThrow({ where: { ...key(organizationId, orderId), status: requireIssued ? { in: [...issuedStatuses] } : undefined }, select: orderDetail });
}

async function compare(tx: Tx, organizationId: string, invoice: Pick<StoredInvoice, 'id' | 'orderId' | 'currency' | 'tax' | 'lines'>,
  order: Awaited<ReturnType<typeof invoiceOrder>>, amounts = false) {
  const [billed, accepted, policy] = await Promise.all([
    tx.supplierInvoiceLine.groupBy({ by: ['position'], where: { organizationId, orderId: invoice.orderId, invoiceId: { not: invoice.id },
      invoice: { status: { in: amounts ? [...recognized] : [...claims] } } }, _sum: { quantity: true } }),
    tx.serviceAcceptance.groupBy({ by: ['position'], where: { organizationId, orderId: invoice.orderId }, _sum: { quantity: true } }),
    tx.matchingPolicy.findUnique({ where: { organizationId_currency: { organizationId, currency: invoice.currency } },
      select: { priceTolerance: true, taxTolerance: true } })
  ]);
  const quantities = new Map(billed.map(row => [row.position, new Decimal(row._sum.quantity ?? 0)]));
  const services = new Map(accepted.map(row => [row.position, new Decimal(row._sum.quantity ?? 0)]));
  const ordered = new Map(order.lines.map(line => [line.position, line]));
  const data = invoice.lines.map(line => {
    const approved = ordered.get(line.position);
    if (!approved) throw new ConflictException('A billed line is absent from the approved order.');
    const kind = approved.kind ?? approved.item.kind;
    return { position: line.position, name: approved.name, sku: approved.sku, kind, ordered: approved.quantity,
      received: kind === 'SERVICE' ? services.get(line.position) ?? new Decimal(0) : approved.accepted,
      approvedPrice: approved.unitPrice, claimed: quantities.get(line.position) ?? new Decimal(0), quantity: line.quantity, price: line.unitPrice };
  });
  const report = matchInvoice(data, invoice.tax, policy ?? { taxTolerance: new Decimal(0), priceTolerance: new Decimal(0) });
  const commitment = data.reduce((total, line) => {
    const prior = moneyRound(line.claimed.times(line.approvedPrice));
    const cumulative = moneyRound(line.claimed.plus(line.quantity).times(line.approvedPrice));
    return total.plus(cumulative.minus(prior));
  }, new Decimal(0));
  return { report, commitment };
}

function summarize(invoice: Prisma.SupplierInvoiceGetPayload<{ select: typeof header }>) {
  return { ...invoice, outstanding: payableInvoice(invoice.status) ? new Decimal(invoice.total).minus(invoice.paid) : new Decimal(0),
    payableBalance: payableInvoice(invoice.status) ? new Decimal(invoice.total).minus(invoice.paid).minus(invoice.held) : new Decimal(0),
    overdue: payableInvoice(invoice.status) && invoice.dueDate < today() };
}

@Injectable()
export class Invoices {
  constructor(private readonly db: Database) {}

  context(organizationId: string, actorId: string) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      assertPayables(actor.roles);
      return { finance: canApproveInvoices(actor.roles), configure: canManage(actor.roles) };
    });
  }

  overview(organizationId: string, actorId: string) {
    return this.db.transaction(async tx => {
      assertPayables((await membership(tx, organizationId, actorId)).roles);
      const open = { organizationId, status: { in: ['APPROVED', 'PARTIALLY_PAID'] } } satisfies Prisma.SupplierInvoiceWhereInput;
      const [outstanding, overdue, disputed] = await Promise.all([
        tx.supplierInvoice.groupBy({ by: ['currency'], where: open,
          _sum: { total: true, paid: true, held: true }, _count: { id: true }, orderBy: { currency: 'asc' } }),
        tx.supplierInvoice.groupBy({ by: ['currency'], where: { ...open, dueDate: { lt: today() } },
          _sum: { total: true, paid: true }, _count: { id: true } }),
        tx.supplierInvoice.count({ where: { organizationId, status: 'DISPUTED' } })
      ]);
      return { disputed, currencies: outstanding.map(row => {
        const late = overdue.find(item => item.currency === row.currency);
        return { currency: row.currency, outstanding: new Decimal(row._sum.total ?? 0).minus(row._sum.paid ?? 0),
          held: row._sum.held ?? new Decimal(0), overdue: new Decimal(late?._sum.total ?? 0).minus(late?._sum.paid ?? 0),
          openCount: row._count.id, overdueCount: late?._count.id ?? 0 };
      }) };
    });
  }

  list(organizationId: string, actorId: string, query: z.output<typeof invoiceList>) {
    return this.db.transaction(async tx => {
      assertPayables((await membership(tx, organizationId, actorId)).roles);
      const where: Prisma.SupplierInvoiceWhereInput = { organizationId, orderId: query.orderId, status: query.status, AND: [
        query.overdue ? { status: { in: ['APPROVED', 'PARTIALLY_PAID'] }, dueDate: { lt: today() } } : {}
      ], OR: query.search ? [{ number: match(query.search) }, { order: { number: match(query.search) } },
        { order: { supplierName: match(query.search) } }] : undefined };
      const [items, total] = await Promise.all([
        tx.supplierInvoice.findMany({ where, select: header, orderBy: [{ dueDate: query.order }, { id: 'asc' }], ...paginate(query) }),
        tx.supplierInvoice.count({ where })
      ]);
      return result(items.map(summarize), total, query);
    });
  }

  orders(organizationId: string, actorId: string, query: Filters) {
    return this.db.transaction(async tx => {
      assertPayables((await membership(tx, organizationId, actorId)).roles);
      const where: Prisma.PurchaseOrderWhereInput = { organizationId, status: { in: [...issuedStatuses] },
        OR: query.search ? [{ number: match(query.search) }, { supplierName: match(query.search) }] : undefined };
      const [items, total] = await Promise.all([
        tx.purchaseOrder.findMany({ where, select: { id: true, number: true, supplierName: true, currency: true }, orderBy: [{ createdAt: query.order }, { id: 'asc' }], ...paginate(query) }),
        tx.purchaseOrder.count({ where })
      ]);
      return result(items, total, query);
    });
  }

  order(organizationId: string, actorId: string, id: string) {
    return this.db.transaction(async tx => {
      assertPayables((await membership(tx, organizationId, actorId)).roles);
      const order = await invoiceOrder(tx, organizationId, id);
      return { id: order.id, number: order.number, supplierName: order.supplierName, currency: order.currency, lines: order.lines };
    });
  }

  get(organizationId: string, actorId: string, id: string) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      assertPayables(actor.roles);
      const invoice = await tx.supplierInvoice.findUniqueOrThrow({ where: key(organizationId, id), select: detail });
      const order = await invoiceOrder(tx, organizationId, invoice.orderId, false);
      const finance = canApproveInvoices(actor.roles);
      const history = await tx.procurementAudit.findMany({ where: { organizationId, entity: 'invoice', entityId: id },
        select: { id: true, action: true, details: true, createdAt: true }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 60 });
      return { ...invoice, ...summarize(invoice), order: { ...invoice.order, lines: order.lines }, history, permissions: {
        edit: editableInvoice(invoice.status), match: editableInvoice(invoice.status) || invoice.status === 'MATCHED', resolve: finance && invoice.status === 'DISPUTED',
        approve: finance && invoice.status === 'MATCHED', cancel: finance && (editableInvoice(invoice.status) || invoice.status === 'MATCHED'),
        reverse: finance && invoice.status === 'APPROVED' && invoice.paid.isZero() && invoice.held.isZero(),
        pay: finance && payableInvoice(invoice.status) && invoice.total.minus(invoice.paid).minus(invoice.held).gt(0)
      } };
    });
  }

  save(organizationId: string, actorId: string, draft: Draft, edit?: { id: string; revision: number }) {
    return this.db.transaction(async tx => {
      assertPayables((await membership(tx, organizationId, actorId)).roles);
      if (edit) {
        const prior = await tx.supplierInvoice.findUniqueOrThrow({ where: key(organizationId, edit.id),
          select: { orderId: true, revision: true, status: true } });
        if (!editableInvoice(prior.status) || prior.revision !== edit.revision || prior.orderId !== draft.orderId) {
          throw new ConflictException('Reload the invoice. Only draft or disputed invoices can be edited, and their order is fixed.');
        }
      }
      const order = await invoiceOrder(tx, organizationId, draft.orderId);
      if (draft.currency !== order.currency) throw new BadRequestException('Invoice currency must match the purchase order.');
      if (draft.invoiceDate > today()) throw new BadRequestException('Invoice date cannot be in the future.');
      const lines = draft.lines.map(line => {
        if (!order.lines.some(ordered => ordered.position === line.position)) throw new BadRequestException('Charges must refer to an approved order line.');
        return { ...line, total: moneyRound(new Decimal(line.quantity).times(line.unitPrice)) };
      });
      const subtotal = lines.reduce((sum, line) => sum.plus(line.total), new Decimal(0));
      const total = subtotal.plus(draft.tax).minus(draft.discount);
      if (!total.gt(0)) throw new BadRequestException('The invoice total must be positive after discounts.');
      const data = { number: draft.number, numberKey: draft.number.normalize('NFKC').toUpperCase(),
        invoiceDate: draft.invoiceDate, dueDate: draft.dueDate, currency: draft.currency, tax: draft.tax, discount: draft.discount, subtotal, total };
      const saved = edit ? await tx.supplierInvoice.update({ where: key(organizationId, edit.id), data: {
        ...data, status: 'DRAFT', reviewReason: null, matchReport: Prisma.DbNull, revision: { increment: 1 }
      }, select: header }) : await tx.supplierInvoice.create({ data: { ...data, organizationId, orderId: order.id,
        supplierId: order.supplierId, createdBy: actorId }, select: header });
      if (edit) await tx.supplierInvoiceLine.deleteMany({ where: { organizationId, orderId: order.id, invoiceId: saved.id } });
      await tx.supplierInvoiceLine.createMany({ data: lines.map(line => ({ ...line, organizationId, orderId: order.id, invoiceId: saved.id })) });
      await audit(tx, organizationId, actorId, 'invoice', saved.id, edit ? 'invoice_edited' : 'invoice_created', { number: saved.number, total: total.toString() });
      return summarize(saved);
    });
  }

  action(organizationId: string, actorId: string, id: string, input: z.output<typeof actionInput>) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      if (input.action === 'match') assertPayables(actor.roles);
      else assertFinance(actor.roles);
      const invoice = await tx.supplierInvoice.findUniqueOrThrow({ where: key(organizationId, id), select: { ...detail, postingSequence: true } });
      if (invoice.revision !== input.revision) throw new ConflictException('This invoice changed. Reload it before continuing.');
      const order = await invoiceOrder(tx, organizationId, invoice.orderId, input.action !== 'cancel');
      if (input.action === 'match' || input.action === 'resolve') {
        if ((!editableInvoice(invoice.status) && invoice.status !== 'MATCHED') || (input.action === 'resolve' && invoice.status !== 'DISPUTED')) throw new ConflictException('This invoice cannot be matched in its current state.');
        const { report } = await compare(tx, organizationId, invoice, order);
        const resolving = input.action === 'resolve';
        if (resolving && report.blocked) throw new ConflictException('Correct quantities or record missing acceptance before resolving this invoice.');
        await tx.supplierInvoice.update({ where: key(organizationId, id), data: { status: 'PENDING_MATCHING' }, select: { id: true } });
        await audit(tx, organizationId, actorId, 'invoice', id, 'invoice_pending_matching');
        const status = resolving || report.matched ? 'MATCHED' : 'DISPUTED';
        return this.transition(tx, organizationId, actorId, invoice, status, {
          matchReport: report, reviewReason: resolving ? input.reason : null
        }, input.reason);
      }
      if (input.action === 'approve') {
        if (invoice.status !== 'MATCHED') throw new ConflictException('Only a matched invoice can be approved.');
        const { report } = await compare(tx, organizationId, invoice, order);
        if (report.blocked || (!report.matched && !invoice.reviewReason)) {
          throw new ConflictException('Matching evidence or policy has changed. Run matching again before approving.');
        }
        const { commitment } = await compare(tx, organizationId, invoice, order, true);
        const budget = await tx.departmentBudget.findUniqueOrThrow({ where: key(organizationId, order.approval.budgetId),
          select: { id: true, allocated: true, committed: true, spent: true, reserved: true } });
        if (commitment.gt(budget.committed) || available(budget).plus(commitment).lt(invoice.total)) {
          throw new ConflictException('Available budget cannot cover this invoice variance.');
        }
        const sequence = await tx.supplierInvoice.findFirst({ where: { organizationId, orderId: invoice.orderId, postingSequence: { not: null } },
          orderBy: { postingSequence: 'desc' }, select: { postingSequence: true } });
        await this.post(tx, organizationId, actorId, invoice, budget.id, commitment, 'RECOGNITION', input.reason);
        return this.transition(tx, organizationId, actorId, invoice, 'APPROVED',
          { commitmentUsed: commitment, approvedAt: new Date(), postingSequence: (sequence?.postingSequence ?? 0) + 1 }, input.reason);
      }
      if (input.action === 'cancel') {
        if (!editableInvoice(invoice.status) && invoice.status !== 'MATCHED') throw new ConflictException('Only unapproved invoices can be cancelled.');
        return this.transition(tx, organizationId, actorId, invoice, 'CANCELLED', {}, input.reason);
      }
      if (invoice.status !== 'APPROVED' || !invoice.paid.isZero() || !invoice.held.isZero() || invoice.postingSequence === null) {
        throw new ConflictException('Only an unsettled invoice without an active payment can be reversed.');
      }
      const later = await tx.supplierInvoice.findFirst({ where: { organizationId, orderId: invoice.orderId,
        postingSequence: { gt: invoice.postingSequence }, status: { in: [...recognized] } }, select: { id: true } });
      if (later) throw new ConflictException('Reverse later active invoices for this order first.');
      await this.post(tx, organizationId, actorId, invoice, order.approval.budgetId, invoice.commitmentUsed, 'REVERSAL', input.reason);
      return this.transition(tx, organizationId, actorId, invoice, 'REVERSED', {}, input.reason);
    });
  }

  private async transition(tx: Tx, organizationId: string, actorId: string, invoice: StoredInvoice, status: 'MATCHED' | 'DISPUTED' | 'APPROVED' | 'CANCELLED' | 'REVERSED',
    details: Prisma.SupplierInvoiceUpdateInput, reason: string) {
    const updated = await tx.supplierInvoice.update({ where: key(organizationId, invoice.id), data: {
      ...details, status, revision: { increment: 1 }
    }, select: header });
    await audit(tx, organizationId, actorId, 'invoice', invoice.id, 'invoice_' + status.toLowerCase(), { number: invoice.number, reason },
      status === 'DISPUTED' ? { audience: financeRoles } : undefined,
      { before: { status: invoice.status }, after: { status } });
    return summarize(updated);
  }

  private async post(tx: Tx, organizationId: string, actorId: string, invoice: StoredInvoice, budgetId: string,
    commitment: Prisma.Decimal, kind: 'RECOGNITION' | 'REVERSAL', reason: string) {
    const reverse = kind === 'REVERSAL';
    const committedDelta = reverse ? commitment : commitment.negated();
    const expenditureDelta = reverse ? invoice.total.negated() : invoice.total;
    await tx.departmentBudget.update({ where: key(organizationId, budgetId),
      data: { committed: { increment: committedDelta }, spent: { increment: expenditureDelta } }, select: { id: true } });
    await tx.invoicePosting.create({ data: { organizationId, invoiceId: invoice.id, kind, committedDelta, expenditureDelta, reason, actorId }, select: { invoiceId: true } });
    await audit(tx, organizationId, actorId, 'budget', budgetId, 'invoice_' + kind.toLowerCase(),
      { invoiceId: invoice.id, currency: invoice.currency, committedDelta: committedDelta.toString(), expenditureDelta: expenditureDelta.toString() });
  }

  policies(organizationId: string, actorId: string) {
    return this.db.transaction(async tx => {
      assertPayables((await membership(tx, organizationId, actorId)).roles);
      return tx.matchingPolicy.findMany({ where: { organizationId }, orderBy: { currency: 'asc' },
        select: { currency: true, priceTolerance: true, taxTolerance: true } });
    });
  }

  configure(organizationId: string, actorId: string, policy: z.output<typeof policyInput>) {
    return this.db.transaction(async tx => {
      await membership(tx, organizationId, actorId, true);
      const { currency, ...data } = policy;
      const saved = await tx.matchingPolicy.upsert({ where: { organizationId_currency: { organizationId, currency } },
        create: { organizationId, ...policy }, update: data, select: { currency: true, priceTolerance: true, taxTolerance: true } });
      await audit(tx, organizationId, actorId, 'matching_policy', currency, 'policy_saved', policy);
      return saved;
    });
  }
}
