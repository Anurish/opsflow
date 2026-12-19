import { randomUUID } from 'node:crypto';
import { call, itemInput, setup } from './procurement-fixture';

export type PurchaseFixture = Awaited<ReturnType<typeof setupPurchasing>>;
export type Order = { id: string; number: string; status: string; revision: number; total: string; receivedValue: string; releasedValue: string };
export const today = () => new Date().toISOString().slice(0, 10);
export const warehouseInput = (code: string, name: string) => ({ code, name, address: '420 Test Avenue, Portland', active: true });
export type Draft = { id: string; revision: number };
export type ReceiptRequest = ReturnType<typeof receiptInput>;

export async function setupPurchasing(label: string) {
  const fixture = await setup(label);
  const { owner, finance, procurement, org, supplier, item } = fixture;
  const base = org + '/purchasing';
  await call(owner, org + '/members/' + finance.id, 200, 'PATCH', { roles: ['FINANCE_OFFICER', 'WAREHOUSE_OFFICER'] });
  await call(owner, procurement + '/catalogue/' + item!.id, 200, 'PATCH', { ...itemInput(supplier!.id), stockTracked: true });
  const service = await call<{ id: string }>(owner, procurement + '/catalogue', 201, 'POST', {
    ...itemInput(supplier!.id), name: 'Assembly service', sku: 'LAB-HOUR-1', kind: 'SERVICE', unit: 'hour'
  });
  const nonStock = await call<{ id: string }>(owner, procurement + '/catalogue', 201, 'POST', {
    ...itemInput(supplier!.id), name: 'Facility signage', sku: 'SIGN-80'
  });
  const warehouse = await call<{ id: string; name: string }>(owner, base + '/warehouses', 201, 'POST', warehouseInput('CENTRAL', 'Central warehouse'));
  const otherWarehouse = await call<{ id: string; name: string }>(owner, base + '/warehouses', 201, 'POST', warehouseInput('EAST', 'East warehouse'));
  return { ...fixture, base, warehouse, otherWarehouse, service, nonStock };
}

export function draftPurchase(fixture: PurchaseFixture, quantity: string, unitPrice: string, includeNonStock = false) {
  return call<Draft>(fixture.employee, fixture.procurement + '/requisitions', 201, 'POST', {
    departmentId: fixture.team.id, supplierId: fixture.supplier!.id, justification: 'Replenish facilities equipment and support installation.',
    deliveryDate: '2099-06-15', currency: 'USD', lines: [{ itemId: fixture.item!.id, quantity, unitPrice },
      ...(includeNonStock ? [{ itemId: fixture.service.id, quantity: '1', unitPrice: '15' },
        { itemId: fixture.nonStock.id, quantity: '2', unitPrice: '2' }] : [])]
  });
}

export async function submitPurchase(fixture: PurchaseFixture, draft: Draft) {
  await call(fixture.employee, fixture.procurement + '/requisitions/' + draft.id + '/submit', 200, 'POST', { revision: draft.revision });
  return approveStage(fixture, draft.id);
}

async function approveStage(fixture: PurchaseFixture, id: string) {
  const path = fixture.procurement + '/requisitions/' + id;
  const manager = await call<{ revision: number; permissions: { decide: string } }>(fixture.manager, path);
  const result = await call<{ status: string }>(fixture.manager, path + '/decision', 200, 'POST', {
    revision: manager.revision, stageId: manager.permissions.decide, decision: 'APPROVE', comment: 'Facilities purchase authorized.'
  });
  if (result.status === 'PENDING_APPROVAL') {
    const finance = await call<{ revision: number; permissions: { decide: string } }>(fixture.finance, path);
    await call(fixture.finance, path + '/decision', 200, 'POST', {
      revision: finance.revision, stageId: finance.permissions.decide, decision: 'APPROVE', comment: 'Funding reviewed.'
    });
  }
  return id;
}

export async function issueOrder(fixture: PurchaseFixture, order: Order) {
  return call<Order>(fixture.owner, fixture.base + '/orders/' + order.id + '/transition', 200, 'POST',
    { action: 'issue', revision: order.revision, reason: '' });
}

export async function createOrder(fixture: PurchaseFixture, requisitionId: string) {
  return call<Order>(fixture.owner, fixture.base + '/orders', 201, 'POST', { requisitionId, warehouseId: fixture.warehouse.id });
}

export const receiptInput = (fixture: PurchaseFixture, reference: string, accepted: string, damaged = '0', rejected = '0') => ({
  warehouseId: fixture.warehouse.id, reference, requestKey: randomUUID(), receiptDate: today(), notes: '',
  lines: [{ position: 0, accepted, damaged, rejected }]
});
