import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma, type InventoryOperationKind, type Role } from '@prisma/client';
import type { z } from 'zod';
import { Database } from '../infrastructure';
import { canManage, membership } from '../rbac';
import { audit, key, managesRecords, match, option, paginate, result } from '../procurement/records';
import type { adjustmentInput, movementList, stockList, thresholdInput, transferInput, warehouseInput, warehouseList } from './input';

type Tx = Prisma.TransactionClient;
export const Decimal = Prisma.Decimal.clone({ precision: 40 });
export const canReceive = (roles: Role[]) => roles.includes('WAREHOUSE_OFFICER');
export const canViewStock = (roles: Role[]) => managesRecords(roles) || canReceive(roles) || roles.includes('FINANCE_OFFICER');
const warehouseFields = { ...option, code: true, address: true, active: true } satisfies Prisma.WarehouseSelect;
const stockItem = { ...option, sku: true, unit: true } satisfies Prisma.CatalogueItemSelect;
const stockFields = { quantity: true, threshold: true, low: true, item: { select: stockItem }, warehouse: { select: warehouseFields } } satisfies Prisma.StockBalanceSelect;
const movementFields = { delta: true, balanceAfter: true, balance: { select: { item: { select: stockItem }, warehouse: { select: option } } } } satisfies Prisma.StockMovementSelect;
const operationFields = { id: true, kind: true, reason: true, actorName: true, createdAt: true, receiptId: true, movements: { select: movementFields } } satisfies Prisma.InventoryOperationSelect;
const alertRoles: Role[] = ['OWNER', 'ADMIN', 'WAREHOUSE_OFFICER'];
const stockKey = (organizationId: string, warehouseId: string, itemId: string) => ({
  organizationId_warehouseId_itemId: { organizationId, warehouseId, itemId }
});

export async function replayable<T>(db: Database, execute: (tx: Tx) => Promise<T>) {
  try { return await db.transaction(execute); }
  catch (error) {
    // A competing insert may reach the unique index before the serializable retry.
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
    return db.transaction(execute);
  }
}

async function lowStockEvent(tx: Tx, organizationId: string, actorId: string, warehouseId: string, itemId: string, quantity: Prisma.Decimal) {
  await audit(tx, organizationId, actorId, 'inventory_item', itemId, 'low_stock',
    { warehouseId, quantity: quantity.toString() }, { audience: alertRoles });
}

type StockChange = { warehouseId: string; itemId: string; delta: Prisma.Decimal };

export async function recordMovements(tx: Tx, organizationId: string, actorId: string, operationId: string, changes: StockChange[]) {
  for (const { warehouseId, itemId, delta } of changes) {
    const where = stockKey(organizationId, warehouseId, itemId);
    const previous = await tx.stockBalance.findUnique({ where, select: { quantity: true, threshold: true, low: true } });
    const quantity = new Decimal(previous?.quantity ?? 0).plus(delta);
    if (quantity.lt(0)) throw new ConflictException('This operation would make warehouse stock negative.');
    if (quantity.gte('10000000000000')) throw new ConflictException('This operation exceeds the supported stock quantity.');
    const low = previous?.threshold != null && quantity.lt(previous.threshold);
    await tx.stockBalance.upsert({ where, create: { organizationId, warehouseId, itemId, quantity, threshold: previous?.threshold, low },
      update: { quantity, low }, select: { itemId: true } });
    await tx.stockMovement.create({ data: { organizationId, operationId, warehouseId, itemId, delta, balanceAfter: quantity },
      select: { itemId: true } });
    if (low && !previous?.low) await lowStockEvent(tx, organizationId, actorId, warehouseId, itemId, quantity);
  }
}

export async function openWarehouse(tx: Tx, organizationId: string, id: string) {
  return tx.warehouse.findUniqueOrThrow({ where: { ...key(organizationId, id), active: true }, select: warehouseFields });
}

export async function createOperation(tx: Tx, organizationId: string, actorId: string, input: {
  kind: InventoryOperationKind; requestKey: string; fingerprint: string; reason: string; receiptId?: string;
}, changes: StockChange[]) {
  const { name } = await tx.user.findUniqueOrThrow({ where: { id: actorId }, select: { name: true } });
  const operation = await tx.inventoryOperation.create({ data: { organizationId, actorId, actorName: name, ...input }, select: { id: true } });
  await recordMovements(tx, organizationId, actorId, operation.id, changes);
  await audit(tx, organizationId, actorId, 'inventory_operation', operation.id, input.kind.toLowerCase(),
    { receiptId: input.receiptId ?? null, movements: changes.map(change => ({ ...change, delta: change.delta.toString() })) });
  return operation;
}

async function assertStockItem(tx: Tx, organizationId: string, itemId: string) {
  await tx.catalogueItem.findUniqueOrThrow({ where: { ...key(organizationId, itemId), stockTracked: true, kind: 'PRODUCT' }, select: { id: true } });
}

@Injectable()
export class Inventory {
  constructor(private readonly db: Database) {}

  warehouses(organizationId: string, actorId: string, query: z.output<typeof warehouseList>) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      if (!canViewStock(actor.roles)) throw new ForbiddenException('You cannot view warehouses.');
      const where = { organizationId, active: query.active === undefined ? undefined : query.active === 'true',
        OR: query.search ? [{ name: match(query.search) }, { code: match(query.search) }] : undefined };
      const [items, total] = await Promise.all([
        tx.warehouse.findMany({ where, select: warehouseFields, orderBy: [{ name: query.order }, { id: 'asc' }], ...paginate(query) }),
        tx.warehouse.count({ where })
      ]);
      return result(items, total, query);
    });
  }

  saveWarehouse(organizationId: string, actorId: string, input: z.output<typeof warehouseInput>, id?: string) {
    return this.db.transaction(async tx => {
      await membership(tx, organizationId, actorId, true);
      if (id && !input.active) {
        const [stock, orders] = await Promise.all([
          tx.stockBalance.count({ where: { organizationId, warehouseId: id, quantity: { gt: 0 } } }),
          tx.purchaseOrder.count({ where: { organizationId, warehouseId: id, status: { in: ['DRAFT', 'ISSUED', 'PARTIALLY_RECEIVED'] } } })
        ]);
        if (stock || orders) throw new ConflictException('Move the remaining stock and resolve open orders before deactivating this warehouse.');
      }
      const warehouse = id ? await tx.warehouse.update({ where: key(organizationId, id), data: input, select: warehouseFields })
        : await tx.warehouse.create({ data: { organizationId, ...input }, select: warehouseFields });
      await audit(tx, organizationId, actorId, 'warehouse', warehouse.id, id ? 'updated' : 'created', { active: warehouse.active });
      return warehouse;
    });
  }

  stock(organizationId: string, actorId: string, query: z.output<typeof stockList>) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      if (!canViewStock(actor.roles)) throw new ForbiddenException('You cannot view inventory.');
      const where = { organizationId, warehouseId: query.warehouseId, itemId: query.itemId,
        low: query.low === undefined ? undefined : query.low === 'true',
        warehouse: query.low === 'true' ? { active: true } : undefined,
        OR: query.search ? [{ item: { name: match(query.search) } }, { item: { sku: match(query.search) } },
          { warehouse: { name: match(query.search) } }] : undefined };
      const [items, total] = await Promise.all([
        tx.stockBalance.findMany({ where, select: stockFields, orderBy: [{ item: { name: query.order } }, { warehouseId: 'asc' }, { itemId: 'asc' }], ...paginate(query) }),
        tx.stockBalance.count({ where })
      ]);
      return result(items.map(item => ({ ...item, id: item.warehouse.id + '/' + item.item.id })), total, query);
    });
  }

  movements(organizationId: string, actorId: string, query: z.output<typeof movementList>) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      if (!canViewStock(actor.roles)) throw new ForbiddenException('You cannot view inventory movements.');
      const where = { organizationId, kind: query.kind, AND: [{
        movements: query.itemId || query.warehouseId ? { some: { organizationId, itemId: query.itemId, warehouseId: query.warehouseId } } : undefined
      }, { OR: query.search ? [{ reason: match(query.search) }, { movements: { some: { organizationId,
        balance: { item: { OR: [{ name: match(query.search) }, { sku: match(query.search) }] } }
      } } }] : undefined }] };
      const [items, total] = await Promise.all([
        tx.inventoryOperation.findMany({ where, select: operationFields, orderBy: [{ createdAt: query.order }, { id: 'asc' }], ...paginate(query) }),
        tx.inventoryOperation.count({ where })
      ]);
      return result(items, total, query);
    });
  }

  threshold(organizationId: string, actorId: string, { warehouseId, itemId, threshold }: z.output<typeof thresholdInput>) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, actorId);
      if (!canReceive(actor.roles) && !canManage(actor.roles)) throw new ForbiddenException('You cannot configure stock thresholds.');
      await openWarehouse(tx, organizationId, warehouseId);
      await assertStockItem(tx, organizationId, itemId);
      const where = stockKey(organizationId, warehouseId, itemId);
      const previous = await tx.stockBalance.findUnique({ where, select: { quantity: true, low: true } });
      const low = threshold !== null && new Decimal(previous?.quantity ?? 0).lt(threshold);
      const item = await tx.stockBalance.upsert({ where, create: { organizationId, warehouseId, itemId, quantity: previous?.quantity ?? 0, threshold, low },
        update: { threshold, low }, select: stockFields });
      await audit(tx, organizationId, actorId, 'inventory_item', itemId, 'threshold_changed', { warehouseId, threshold });
      if (low && !previous?.low) await lowStockEvent(tx, organizationId, actorId, warehouseId, itemId, item.quantity);
      return item;
    });
  }

  move(organizationId: string, actorId: string, input: z.output<typeof adjustmentInput> | z.output<typeof transferInput>) {
    const quantity = new Decimal(input.quantity);
    const kind = 'from' in input ? 'TRANSFER' : 'ADJUSTMENT';
    const changes = 'from' in input
      ? [{ warehouseId: input.from, itemId: input.itemId, delta: quantity.negated() }, { warehouseId: input.to, itemId: input.itemId, delta: quantity }]
      : [{ warehouseId: input.warehouseId, itemId: input.itemId, delta: input.direction === 'increase' ? quantity : quantity.negated() }];
    const fingerprint = JSON.stringify([kind, input.reason, changes.map(change => [change.warehouseId, change.itemId, change.delta.toString()])]);
    return replayable(this.db, async tx => {
      const actor = await membership(tx, organizationId, actorId);
      if (!canReceive(actor.roles)) throw new ForbiddenException('Only warehouse officers can move stock.');
      const previous = await tx.inventoryOperation.findUnique({
        where: { organizationId_requestKey: { organizationId, requestKey: input.requestKey } },
        select: { id: true, fingerprint: true }
      });
      if (previous && previous.fingerprint !== fingerprint) throw new ConflictException('This operation key has already been used.');
      if (!previous) {
        await assertStockItem(tx, organizationId, input.itemId);
        for (const { warehouseId } of changes) await openWarehouse(tx, organizationId, warehouseId);
      }
      const operation = previous ?? await createOperation(tx, organizationId, actorId, { kind, requestKey: input.requestKey, reason: input.reason, fingerprint }, changes);
      return tx.inventoryOperation.findUniqueOrThrow({ where: key(organizationId, operation.id), select: operationFields });
    });
  }
}
