import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma, type Role } from '@prisma/client';
import { z } from 'zod';
import { Database } from '../infrastructure';
import { membership } from '../rbac';
import { audit, key, managesRecords, match, option, paginate, result } from '../procurement/records';
import type { listInput } from '../procurement/input';
import type { orderInput, orderList, receiptInput, transitionInput } from './input';
import { canReceive, canViewStock, createOperation, Decimal, openWarehouse, replayable } from './stock';

type Tx = Prisma.TransactionClient;
type Filters = z.output<typeof listInput>;
type Actor = Awaited<ReturnType<typeof membership>>;
const orderFields = { id: true, requisitionId: true, number: true, issuerName: true, supplierId: true, supplierName: true, paymentTerms: true,
  warehouseId: true, shipToName: true, shipToAddress: true, departmentName: true, deliveryDate: true, currency: true,
  total: true, receivedValue: true, releasedValue: true, status: true, revision: true, issuedAt: true, createdAt: true } satisfies Prisma.PurchaseOrderSelect;
const orderLine = { position: true, itemId: true, name: true, sku: true, unit: true, stockTracked: true,
  quantity: true, unitPrice: true, total: true, accepted: true, damaged: true, rejected: true, kind: true, item: { select: { kind: true } } } satisfies Prisma.PurchaseOrderLineSelect;
const orderWithLines = { ...orderFields, lines: { orderBy: { position: 'asc' }, select: orderLine } } satisfies Prisma.PurchaseOrderSelect;
const orderActor = { approval: { select: { budgetId: true, requisition: { select: { requesterId: true } } } } };
const receiptFields = { id: true, reference: true, receiptDate: true, warehouseId: true, warehouseName: true, receivedBy: true, notes: true,
  createdAt: true, lines: { orderBy: { position: 'asc' }, select: { position: true, accepted: true, damaged: true, rejected: true,
    orderLine: { select: { name: true, sku: true, unit: true, stockTracked: true } } } } } satisfies Prisma.GoodsReceiptSelect;
const purchasingRoles: Role[] = ['OWNER', 'ADMIN', 'PROCUREMENT_OFFICER'];
const approvedSnapshot = z.object({
  department: z.object({ name: z.string() }),
  supplier: z.object({ id: z.uuid(), name: z.string() }),
  deliveryDate: z.iso.datetime(), currency: z.string().length(3),
  lines: z.array(z.object({ position: z.number().int(), itemId: z.uuid(), name: z.string(), sku: z.string(), unit: z.string(),
    quantity: z.string(), unitPrice: z.string(), total: z.string() })).min(1).max(30)
});
const processed = (line: { accepted: Prisma.Decimal; damaged: Prisma.Decimal; rejected: Prisma.Decimal }) =>
  new Decimal(line.accepted).plus(line.damaged).plus(line.rejected);
const receiving = (status: string) => status === 'ISSUED' || status === 'PARTIALLY_RECEIVED';
const closeable = (status: string) => status === 'PARTIALLY_RECEIVED' || status === 'RECEIVED';
const cancellable = (status: string) => status === 'DRAFT' || status === 'ISSUED';
const orderMoney = (value: Prisma.Decimal) => value.toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
const visible = (actor: Actor): Prisma.PurchaseOrderWhereInput =>
  canViewStock(actor.roles) ? {} : { approval: { requisition: { requesterId: actor.userId } } };

function assertPurchasing(roles: Role[]) {
  if (!managesRecords(roles)) throw new ForbiddenException('You cannot manage purchase orders.');
}

async function verifyIssuable(tx: Tx, organizationId: string, supplierId: string, warehouseId: string) {
  const supplier = await tx.supplier.findUnique({ where: key(organizationId, supplierId),
    select: { status: true, archivedAt: true, paymentTerms: true } });
  if (!supplier || supplier.archivedAt || supplier.status !== 'ACTIVE') throw new ConflictException('The order supplier must be active.');
  const warehouse = await openWarehouse(tx, organizationId, warehouseId);
  return { supplier, warehouse };
}

function presenter(item: Prisma.PurchaseOrderGetPayload<{ select: typeof orderWithLines }>) {
  return { ...item, lines: item.lines.map(line => ({ ...line, kind: line.kind ?? line.item.kind, outstanding: new Decimal(line.quantity).minus(processed(line)) })) };
}

@Injectable()
export class PurchaseOrders {
  constructor(private readonly db: Database) {}

  context(organizationId: string, actorId: string) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      return { purchase: managesRecords(actor.roles), receive: canReceive(actor.roles), inventory: canViewStock(actor.roles),
        warehouses: actor.roles.includes('OWNER') || actor.roles.includes('ADMIN') };
    });
  }

  eligible(organizationId: string, actorId: string, query: Filters) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      assertPurchasing(actor.roles);
      const where: Prisma.RequisitionWhereInput = { organizationId, status: 'APPROVED',
        submissions: { some: { organizationId, outcome: 'APPROVED', order: null } },
        OR: query.search ? [{ id: match(query.search) }, { supplier: { name: match(query.search) } },
          { department: { name: match(query.search) } }] : undefined };
      const [items, total] = await Promise.all([
        tx.requisition.findMany({ where, select: { id: true, department: { select: option }, supplier: { select: option },
          deliveryDate: true, currency: true, total: true, requesterName: true },
        orderBy: [{ createdAt: query.order }, { id: 'asc' }], ...paginate(query) }),
        tx.requisition.count({ where })
      ]);
      return result(items, total, query);
    });
  }

  list(organizationId: string, actorId: string, query: z.output<typeof orderList>) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      const where: Prisma.PurchaseOrderWhereInput = { organizationId, ...visible(actor), supplierId: query.supplierId,
        status: query.status, OR: query.search ? [{ number: match(query.search) }, { supplierName: match(query.search) },
          { departmentName: match(query.search) }, { requisitionId: match(query.search) }] : undefined };
      const [items, total] = await Promise.all([
        tx.purchaseOrder.findMany({ where, select: orderFields, orderBy: [{ createdAt: query.order }, { id: 'asc' }], ...paginate(query) }),
        tx.purchaseOrder.count({ where })
      ]);
      return result(items, total, query);
    });
  }

  get(organizationId: string, actorId: string, id: string) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      const item = await tx.purchaseOrder.findFirstOrThrow({ where: { organizationId, id, ...visible(actor) }, select: orderWithLines });
      const history = await tx.procurementAudit.findMany({ where: { organizationId, entity: 'purchase_order', entityId: id },
        select: { id: true, action: true, createdAt: true, details: true }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 40 });
      const manage = managesRecords(actor.roles);
      const serviceAcceptances = await tx.serviceAcceptance.findMany({ where: { organizationId, orderId: id }, take: 50,
        select: { id: true, position: true, reference: true, quantity: true, acceptedOn: true, reason: true }, orderBy: { createdAt: 'desc' } });
      return { ...presenter(item), history, serviceAcceptances, permissions: { acceptService: manage && Boolean(item.issuedAt) && item.status !== 'CANCELLED', issue: manage && item.status === 'DRAFT',
        close: manage && closeable(item.status), cancel: manage && cancellable(item.status), receive: canReceive(actor.roles) && receiving(item.status) } };
    });
  }

  receipts(organizationId: string, actorId: string, id: string, query: Filters) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      await tx.purchaseOrder.findFirstOrThrow({ where: { organizationId, id, ...visible(actor) }, select: { id: true } });
      const where = { organizationId, orderId: id, reference: query.search ? match(query.search) : undefined };
      const [items, total] = await Promise.all([
        tx.goodsReceipt.findMany({ where, select: receiptFields, orderBy: [{ createdAt: query.order }, { id: 'asc' }], ...paginate(query) }),
        tx.goodsReceipt.count({ where })
      ]);
      return result(items, total, query);
    });
  }

  create(organizationId: string, actorId: string, { requisitionId, warehouseId }: z.output<typeof orderInput>) {
    return replayable(this.db, async tx => {
      const actor = await membership(tx, organizationId, actorId);
      assertPurchasing(actor.roles);
      const existing = await tx.purchaseOrder.findUnique({ where: { organizationId_requisitionId: { organizationId, requisitionId } },
        select: orderFields });
      if (existing) {
        if (existing.warehouseId !== warehouseId) throw new ConflictException('This requisition already has an order with another destination.');
        return existing;
      }
      const request = await tx.requisition.findUniqueOrThrow({ where: key(organizationId, requisitionId),
        select: { status: true, round: true, supplierId: true } });
      if (request.status !== 'APPROVED') throw new ConflictException('Only approved requisitions can be ordered.');
      const approval = await tx.approvalRun.findUniqueOrThrow({
        where: { organizationId_requisitionId_round: { organizationId, requisitionId, round: request.round }, outcome: 'APPROVED' },
        select: { amount: true, snapshot: true }
      });
      const parsed = approvedSnapshot.safeParse(approval.snapshot);
      if (!parsed.success || parsed.data.supplier.id !== request.supplierId) throw new ConflictException('The approved order details are unavailable.');
      const snapshot = parsed.data;
      const { supplier, warehouse } = await verifyIssuable(tx, organizationId, request.supplierId, warehouseId);
      const items = await tx.catalogueItem.findMany({ where: { organizationId, id: { in: snapshot.lines.map(line => line.itemId) } },
        select: { id: true, kind: true, stockTracked: true, unit: true } });
      const tracked = new Map(items.filter(item => item.kind === 'PRODUCT' && item.stockTracked).map(item => [item.id, item.unit]));
      if (snapshot.lines.some(line => tracked.has(line.itemId) && tracked.get(line.itemId) !== line.unit)) {
        throw new ConflictException('A stock item uses a different unit than the approved requisition. Restore the approved unit before ordering.');
      }
      const issuer = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true } });
      const counter = await tx.purchaseOrderCounter.upsert({ where: { organizationId }, create: { organizationId, lastNumber: 1 },
        update: { lastNumber: { increment: 1 } }, select: { lastNumber: true } });
      const order = await tx.purchaseOrder.create({ data: {
        organizationId, requisitionId, warehouseId, round: request.round, supplierId: request.supplierId,
        number: 'PO-' + String(counter.lastNumber).padStart(6, '0'), issuerName: issuer.name, supplierName: snapshot.supplier.name,
        paymentTerms: supplier.paymentTerms, shipToName: warehouse.name, shipToAddress: warehouse.address, departmentName: snapshot.department.name,
        deliveryDate: new Date(snapshot.deliveryDate), currency: snapshot.currency, total: approval.amount
      }, select: orderFields });
      await tx.purchaseOrderLine.createMany({ data: snapshot.lines.map(line => ({
        ...line, organizationId, orderId: order.id, stockTracked: tracked.has(line.itemId), kind: items.find(item => item.id === line.itemId)?.kind
      })) });
      await audit(tx, organizationId, actorId, 'purchase_order', order.id, 'order_created', { number: order.number, requisitionId });
      return order;
    });
  }

  transition(organizationId: string, actorId: string, id: string, input: z.output<typeof transitionInput>) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      assertPurchasing(actor.roles);
      const order = await tx.purchaseOrder.findUniqueOrThrow({ where: key(organizationId, id), select: { ...orderFields, ...orderActor } });
      if (order.revision !== input.revision) throw new ConflictException('This order changed. Reload it before continuing.');
      const { action, reason } = input;
      const permitted = action === 'issue' ? order.status === 'DRAFT' : action === 'close' ? closeable(order.status) : cancellable(order.status);
      if (!permitted) throw new ConflictException('This order cannot be changed in its current state.');
      if (action === 'issue') await verifyIssuable(tx, organizationId, order.supplierId, order.warehouseId);
      const release = action === 'issue' ? new Decimal(0) : new Decimal(order.total).minus(order.receivedValue).minus(order.releasedValue);
      if (release.gt(0)) {
        await tx.departmentBudget.update({ where: key(organizationId, order.approval.budgetId), data: { committed: { decrement: release } }, select: { id: true } });
        await audit(tx, organizationId, actorId, 'budget', order.approval.budgetId, 'order_commitment_released',
          { orderId: id, requisitionId: order.requisitionId, amount: release.toString(), currency: order.currency });
      }
      const status = { issue: 'ISSUED', close: 'CLOSED', cancel: 'CANCELLED' } as const;
      await audit(tx, organizationId, actorId, 'purchase_order', id, 'order_' + status[action].toLowerCase(),
        { number: order.number, reason, released: release.toString() },
        { requesterId: order.approval.requisition.requesterId, audience: action === 'issue' ? ['WAREHOUSE_OFFICER'] : [] },
        { before: { status: order.status }, after: { status: status[action], released: release.toString() } });
      return tx.purchaseOrder.update({ where: key(organizationId, id), select: orderFields, data: {
        status: status[action], revision: { increment: 1 }, releasedValue: { increment: release }, issuedAt: action === 'issue' ? new Date() : undefined
      } });
    });
  }

  receive(organizationId: string, actorId: string, id: string, input: z.output<typeof receiptInput>) {
    const quantities = input.lines.map(line => ({ position: line.position, accepted: new Decimal(line.accepted),
      damaged: new Decimal(line.damaged), rejected: new Decimal(line.rejected) })).sort((left, right) => left.position - right.position);
    const referenceKey = input.reference.normalize('NFKC').toUpperCase();
    const fingerprint = JSON.stringify([input.warehouseId, referenceKey, input.receiptDate.toISOString(), input.notes, quantities]);
    return replayable(this.db, async tx => {
      const actor = await membership(tx, organizationId, actorId);
      if (!canReceive(actor.roles)) throw new ForbiddenException('Only warehouse officers can confirm deliveries.');
      const order = await tx.purchaseOrder.findUniqueOrThrow({ where: key(organizationId, id), select: { ...orderWithLines, ...orderActor } });
      const prior = await tx.goodsReceipt.findFirst({ where: { organizationId, orderId: id, OR: [
        { requestKey: input.requestKey }, { referenceKey }
      ] }, select: { id: true, requestKey: true, fingerprint: true } });
      if (prior) {
        if (prior.fingerprint !== fingerprint || prior.requestKey !== input.requestKey) throw new ConflictException('A receipt already uses this delivery reference or request key.');
        return tx.goodsReceipt.findUniqueOrThrow({ where: key(organizationId, prior.id), select: receiptFields });
      }
      if (!receiving(order.status)) throw new ConflictException('This order is not open for receiving.');
      if (input.receiptDate.toISOString().slice(0, 10) > new Date().toISOString().slice(0, 10)
        || (order.issuedAt && input.receiptDate.toISOString().slice(0, 10) < order.issuedAt.toISOString().slice(0, 10))) {
        throw new BadRequestException('Enter a receipt date between order issuance and today.');
      }
      const warehouse = await openWarehouse(tx, organizationId, input.warehouseId);
      const lines = new Map(order.lines.map(line => [line.position, line]));
      const stock = new Map<string, Prisma.Decimal>();
      const changed = [];
      for (const delta of quantities) {
        const line = lines.get(delta.position);
        if (!line) throw new BadRequestException('A receipt line does not belong to this order.');
        if (!processed(delta).gt(0)) throw new BadRequestException('Enter a positive delivered quantity for each receipt line.');
        if (processed(line).plus(processed(delta)).gt(line.quantity)) {
          throw new ConflictException('The delivery exceeds the outstanding quantity for ' + line.sku + '.');
        }
        const next = { ...line, accepted: new Decimal(line.accepted).plus(delta.accepted),
          damaged: new Decimal(line.damaged).plus(delta.damaged), rejected: new Decimal(line.rejected).plus(delta.rejected) };
        lines.set(line.position, next);
        changed.push(next);
        if (line.stockTracked && delta.accepted.gt(0)) stock.set(line.itemId, new Decimal(stock.get(line.itemId) ?? 0).plus(delta.accepted));
      }
      const receivedValue = [...lines.values()].reduce((total, line) => total.plus(orderMoney(new Decimal(line.accepted).times(line.unitPrice))), new Decimal(0));
      const complete = [...lines.values()].every(line => processed(line).eq(line.quantity));
      const { name } = await tx.user.findUniqueOrThrow({ where: { id: actorId }, select: { name: true } });
      const receipt = await tx.goodsReceipt.create({ data: {
        organizationId, orderId: id, warehouseId: warehouse.id, warehouseName: warehouse.name, reference: input.reference,
        referenceKey, requestKey: input.requestKey, fingerprint, receiptDate: input.receiptDate, notes: input.notes, receivedBy: name
      }, select: { id: true } });
      await tx.goodsReceiptLine.createMany({ data: quantities.map(line => ({ ...line, organizationId, orderId: id, receiptId: receipt.id })) });
      for (const { position, accepted, damaged, rejected } of changed) {
        await tx.purchaseOrderLine.update({ where: { organizationId_orderId_position: { organizationId, orderId: id, position } },
          data: { accepted, damaged, rejected }, select: { position: true } });
      }
      await tx.purchaseOrder.update({ where: key(organizationId, id), select: { id: true }, data: {
        receivedValue, status: complete ? 'RECEIVED' : 'PARTIALLY_RECEIVED', revision: { increment: 1 }
      } });
      if (stock.size) await createOperation(tx, organizationId, actorId, {
        kind: 'RECEIPT', receiptId: receipt.id, requestKey: receipt.id, fingerprint, reason: order.number + ' / ' + input.reference
      }, [...stock].map(([itemId, delta]) => ({ warehouseId: warehouse.id, itemId, delta })));
      await audit(tx, organizationId, actorId, 'purchase_order', id, complete ? 'order_received' : 'order_partially_received',
        { receiptId: receipt.id, reference: input.reference, receivedValue: receivedValue.toString() },
        { requesterId: order.approval.requisition.requesterId, audience: purchasingRoles },
        { before: { status: order.status, receivedValue: order.receivedValue.toString() },
          after: { status: complete ? 'RECEIVED' : 'PARTIALLY_RECEIVED', receivedValue: receivedValue.toString() } });
      return tx.goodsReceipt.findUniqueOrThrow({ where: key(organizationId, receipt.id), select: receiptFields });
    });
  }
}
