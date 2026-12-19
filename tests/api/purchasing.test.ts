import { randomUUID } from 'node:crypto';
import { call, endpoint, itemInput } from '../procurement-fixture';
import { createOrder, draftPurchase, issueOrder, receiptInput, setupPurchasing, submitPurchase, warehouseInput,
  type Order, type PurchaseFixture } from '../purchasing-fixture';

type Listing<T> = { items: T[]; total: number };
type Line = { position: number; quantity: string; accepted: string; damaged: string; rejected: string; outstanding: string; stockTracked: boolean };
type Detail = Order & { lines: Line[] };
type Balance = { quantity: string; low: boolean; warehouse: { id: string }; item: { id: string } };
type Budget = { committed: string; reserved: string; available: string; spent: string };
let fixture: PurchaseFixture;
let mainOrder: Order;
let crossWarehouse: string;

beforeAll(async () => {
  fixture = await setupPurchasing('Purchasing API');
  crossWarehouse = (await call<{ id: string }>(fixture.employee, '/organizations/' + fixture.other.id + '/purchasing/warehouses', 201, 'POST',
    warehouseInput('CENTRAL', 'Other tenant receiving'))).id;
}, 60000);

const orderPath = (id: string) => fixture.base + '/orders/' + id;
const orderDetail = (id: string) => call<Detail>(fixture.owner, orderPath(id));
async function budget() {
  return (await call<Listing<Budget>>(fixture.owner, fixture.procurement + '/budgets')).items[0];
}
async function stock() {
  return (await call<Listing<Balance>>(fixture.finance, fixture.base + '/inventory?limit=100')).items;
}

test('restricts conversion to approved requests and snapshots a unique order without a second commitment', async () => {
  const requisition = await draftPurchase(fixture, '10', '10', true);
  const request = { requisitionId: requisition.id, warehouseId: fixture.warehouse.id };
  await call(fixture.owner, fixture.base + '/orders', 409, 'POST', request);
  await submitPurchase(fixture, requisition);
  expect(await budget()).toMatchObject({ committed: '119', reserved: '0', available: '881', spent: '0' });
  await call(fixture.employee, fixture.base + '/orders', 403, 'POST', request);
  await call(fixture.owner, fixture.base + '/orders', 404, 'POST', { ...request, warehouseId: crossWarehouse });
  const otherBase = '/organizations/' + fixture.other.id + '/purchasing';
  await call(fixture.employee, otherBase + '/orders', 404, 'POST', { ...request, warehouseId: crossWarehouse });
  const catalogue = fixture.procurement + '/catalogue/' + fixture.item!.id;
  const product = { ...itemInput(fixture.supplier!.id), stockTracked: true, unitPrice: '12.9999' };
  await call(fixture.owner, catalogue, 200, 'PATCH', { ...product, unit: 'box' });
  await call(fixture.owner, fixture.base + '/orders', 409, 'POST', request);
  await call(fixture.owner, catalogue, 200, 'PATCH', product);
  const concurrent = await Promise.all([createOrder(fixture, requisition.id), createOrder(fixture, requisition.id)]);
  mainOrder = concurrent[0];
  expect(concurrent[1].id).toBe(mainOrder.id);
  expect(mainOrder).toMatchObject({ number: 'PO-000001', total: '119', status: 'DRAFT' });
  const detail = await orderDetail(mainOrder.id);
  expect(detail.lines.map(line => [line.quantity, line.stockTracked])).toEqual([['10', true], ['1', false], ['2', false]]);
  expect((await call<Listing<Order>>(fixture.employee, fixture.base + '/orders?supplierId=' + fixture.supplier!.id)).total).toBe(1);
  await call(fixture.employee, otherBase + '/orders/' + mainOrder.id, 404);
  await call(fixture.owner, fixture.base + '/orders', 409, 'POST', { ...request, warehouseId: fixture.otherWarehouse.id });
  await call(fixture.owner, orderPath(mainOrder.id) + '/transition', 400, 'POST', { action: 'issue', reason: '', revision: mainOrder.revision, quantity: '30' });
  expect((await budget()).committed).toBe('119');
  mainOrder = await issueOrder(fixture, mainOrder);
  const response = await fetch((process.env.TEST_API ?? 'http://localhost:4000') + '/api' + orderPath(mainOrder.id) + '/pdf', {
    headers: { Cookie: fixture.employee.cookie, Connection: 'close' }
  });
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toContain('application/pdf');
  expect(response.headers.get('content-disposition')).toContain('PO-000001.pdf');
  const pdf = Buffer.from(await response.arrayBuffer());
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdf.length).toBeGreaterThan(5000);
});

test('receives partial and final deliveries with dispositions, exact budget release, and replay protection', async () => {
  const path = orderPath(mainOrder.id) + '/receipts';
  const partial = receiptInput(fixture, 'Manifest A', '4', '1', '1');
  await call(fixture.owner, path, 403, 'POST', partial);
  await call(fixture.finance, path, 404, 'POST', { ...partial, warehouseId: crossWarehouse });
  const [first, duplicate] = await Promise.all([1, 2].map(() =>
    call<{ id: string }>(fixture.finance, path, 201, 'POST', partial)));
  expect(first.id).toBe(duplicate.id);
  await call(fixture.finance, path, 409, 'POST', { ...partial, requestKey: randomUUID(), reference: 'manifest a' });
  await call(fixture.finance, path, 409, 'POST', { ...partial, notes: 'Changed payload.' });
  expect(await orderDetail(mainOrder.id)).toMatchObject({ status: 'PARTIALLY_RECEIVED', receivedValue: '40',
    lines: [{ accepted: '4', damaged: '1', rejected: '1', outstanding: '4' }, {}, {}] });
  expect(await stock()).toMatchObject([{ quantity: '4' }]);
  expect(await budget()).toMatchObject({ committed: '119', spent: '0' });
  const over = receiptInput(fixture, 'Too many', '5');
  await call(fixture.finance, path, 409, 'POST', over);
  const finalInput = receiptInput(fixture, 'Final delivery', '4');
  finalInput.lines.push({ position: 1, accepted: '1', damaged: '0', rejected: '0' },
    { position: 2, accepted: '2', damaged: '0', rejected: '0' });
  const final = await call<{ id: string }>(fixture.finance, path, 201, 'POST', finalInput);
  expect((await call<{ id: string }>(fixture.finance, path, 201, 'POST', finalInput)).id).toBe(final.id);
  const received = await orderDetail(mainOrder.id);
  expect(received).toMatchObject({ status: 'RECEIVED', receivedValue: '99' });
  expect(received.lines.every(line => line.outstanding === '0')).toBe(true);
  expect(await stock()).toMatchObject([{ item: { id: fixture.item!.id }, quantity: '8' }]);
  const receipts = await call<Listing<{ id: string }>>(fixture.employee, path);
  expect(receipts.total).toBe(2);
  await call(fixture.owner, orderPath(mainOrder.id) + '/transition', 409, 'POST',
    { action: 'cancel', revision: received.revision, reason: 'Already delivered' });
  const closed = await call<Order>(fixture.owner, orderPath(mainOrder.id) + '/transition', 200, 'POST',
    { action: 'close', revision: received.revision, reason: 'Damaged and rejected units will not be replaced.' });
  expect(closed).toMatchObject({ status: 'CLOSED', receivedValue: '99', releasedValue: '20' });
  expect(await budget()).toMatchObject({ committed: '99', available: '901', spent: '0' });
});

test('concurrent competing receipts cannot both claim the same open quantity', async () => {
  const requisitionId = await submitPurchase(fixture, await draftPurchase(fixture, '4', '5'));
  const order = await issueOrder(fixture, await createOrder(fixture, requisitionId));
  const path = orderPath(order.id) + '/receipts';
  const requests = ['Competing A', 'Competing B'].map(ref => receiptInput(fixture, ref, '3'));
  const results = await Promise.all(requests.map(input => endpoint(path, fixture.finance.cookie, 'POST', input)));
  expect(results.map(result => result.status).sort()).toEqual([201, 409]);
  const partial = await orderDetail(order.id);
  expect(partial).toMatchObject({ status: 'PARTIALLY_RECEIVED', receivedValue: '15', lines: [{ accepted: '3', outstanding: '1' }] });
  expect(await stock()).toMatchObject([{ quantity: '11' }]);
  await call(fixture.owner, orderPath(order.id) + '/transition', 200, 'POST',
    { action: 'close', revision: partial.revision, reason: 'Supplier discontinued the remaining unit.' });
  expect((await budget()).committed).toBe('114');

  const cancellation = await createOrder(fixture, await submitPurchase(fixture, await draftPurchase(fixture, '1', '12.3456')));
  expect((await budget()).committed).toBe('126.3456');
  const cancelled = await call<Order>(fixture.owner, orderPath(cancellation.id) + '/transition', 200, 'POST',
    { action: 'cancel', revision: cancellation.revision, reason: 'Order cancelled before issuance.' });
  expect(cancelled).toMatchObject({ status: 'CANCELLED', releasedValue: '12.3456' });
  expect((await budget()).committed).toBe('114');
});

test('atomic transfers and adjustments preserve balances, enforce RBAC, and trigger one low-stock alert', async () => {
  const { base, owner, employee, finance, item, warehouse, otherWarehouse, procurement } = fixture;
  const threshold = { warehouseId: warehouse.id, itemId: item!.id, threshold: '10' };
  await call(employee, base + '/inventory', 403);
  await call(employee, base + '/thresholds', 403, 'POST', threshold);
  await call(owner, base + '/thresholds', 200, 'POST', threshold);
  const transfer = { from: warehouse.id, to: otherWarehouse.id, itemId: item!.id, quantity: '2.125',
    requestKey: randomUUID(), reason: 'Replenish the eastern location.' };
  await call(owner, base + '/transfers', 403, 'POST', transfer);
  await call(finance, base + '/transfers', 404, 'POST', { ...transfer, to: crossWarehouse });
  const [first, second] = await Promise.all([1, 2].map(() => call<{ id: string }>(finance, base + '/transfers', 201, 'POST', transfer)));
  expect(first.id).toBe(second.id);
  const balances = await stock();
  expect(balances.find(row => row.warehouse.id === warehouse.id)).toMatchObject({ quantity: '8.875', low: true });
  expect(balances.find(row => row.warehouse.id === otherWarehouse.id)).toMatchObject({ quantity: '2.125', low: false });
  expect((await call<Listing<Balance>>(finance, base + '/inventory?low=true')).total).toBe(1);
  await call(finance, base + '/transfers', 409, 'POST', { ...transfer, quantity: '1' });
  await call(finance, base + '/transfers', 409, 'POST', { ...transfer, quantity: '9', requestKey: randomUUID() });
  const adjustment = { warehouseId: otherWarehouse.id, itemId: item!.id, direction: 'decrease', reason: 'Count correction.',
    quantity: '0.125', requestKey: randomUUID() };
  await call(finance, base + '/adjustments', 400, 'POST', { ...adjustment, reason: '' });
  await call(finance, base + '/adjustments', 201, 'POST', adjustment);
  await call(finance, base + '/adjustments', 409, 'POST', { ...adjustment, requestKey: randomUUID(), quantity: '3' });
  await call(finance, base + '/adjustments', 404, 'POST', { ...adjustment, requestKey: randomUUID(), itemId: fixture.service.id });
  expect((await stock()).find(row => row.warehouse.id === otherWarehouse.id)?.quantity).toBe('2');
  expect((await call<Listing<{ id: string }>>(finance, base + '/movements?kind=TRANSFER')).items.map(row => row.id)).toEqual([first.id]);
  let actions: string[] = [];
  for (let attempt = 0; attempt < 24; attempt++) {
    actions = (await call<Listing<{ action: string }>>(finance, procurement + '/notifications?limit=100')).items.map(notice => notice.action);
    if (actions.includes('low_stock') && actions.includes('order_issued')) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  expect(actions.filter(action => action === 'low_stock')).toHaveLength(1);
  expect(actions).toContain('order_issued');
});
