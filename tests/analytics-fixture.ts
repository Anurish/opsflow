import { randomUUID } from 'node:crypto';
import { budgetInput, call, supplierInput } from './procurement-fixture';
import { createOrder, draftPurchase, issueOrder, receiptInput, setupPurchasing, submitPurchase, today } from './purchasing-fixture';

export async function until<T>(inspect: () => Promise<T>, ready: (value: T) => boolean) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    const value = await inspect();
    if (ready(value)) return value;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('Timed out waiting for a persisted background update.');
}

export async function reportingData(name: string, formulaSupplier = false) {
  const fixture = await setupPurchasing(name);
  if (formulaSupplier) {
    await call(fixture.owner, fixture.procurement + '/suppliers/' + fixture.supplier!.id, 200, 'PATCH',
      { ...supplierInput, name: '=Warehouse Supply' });
    await call(fixture.owner, fixture.procurement + '/budgets', 201, 'POST',
      { ...budgetInput(fixture.team.id), currency: 'EUR', allocated: '230' });
  }
  const approved = await submitPurchase(fixture, await draftPurchase(fixture, '2', '25'));
  const order = await issueOrder(fixture, await createOrder(fixture, approved));
  await call(fixture.finance, fixture.base + '/orders/' + order.id + '/receipts', 201, 'POST', receiptInput(fixture, 'Analytics receiving slip', '2'));
  await call(fixture.finance, fixture.base + '/thresholds', 200, 'POST', { warehouseId: fixture.warehouse.id, itemId: fixture.item!.id, threshold: '3' });
  await call(fixture.owner, fixture.procurement + '/budgets/' + fixture.budget!.id, 200, 'PATCH', { allocated: '1100' });
  const payables = fixture.org + '/payables';
  const due = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
  const invoice = await call<{ id: string; revision: number }>(fixture.finance, payables + '/invoices', 201, 'POST', {
    orderId: order.id, number: 'REPORT-438', invoiceDate: due, dueDate: due, currency: 'USD', tax: '0', discount: '0',
    lines: [{ position: 0, quantity: '1', unitPrice: '25' }]
  });
  const path = payables + '/invoices/' + invoice.id;
  const matched = await call<{ revision: number }>(fixture.finance, path + '/action', 200, 'POST', { action: 'match', revision: invoice.revision, reason: '' });
  await call(fixture.finance, path + '/action', 200, 'POST', { action: 'approve', revision: matched.revision, reason: 'Synthetic review private detail.' });
  for (const [amount, simulateFailure] of [['10', false], ['5', true]] as const) {
    const payment = await call<{ id: string }>(fixture.finance, path + '/payments', 201, 'POST',
      { amount, simulateFailure, requestKey: randomUUID(), reason: 'Synthetic settlement.' });
    await until(() => call<{ items: { id: string; status: string }[] }>(fixture.finance, payables + '/payments'),
      list => list.items.some(row => row.id === payment.id && row.status === (simulateFailure ? 'FAILED' : 'SUCCESSFUL')));
    if (!simulateFailure) await call(fixture.finance, payables + '/payments/' + payment.id + '/reconcile', 200, 'POST');
  }
  await until(() => call<{ items: { action: string }[] }>(fixture.finance, fixture.procurement + '/notifications'),
    result => result.items.some(item => item.action === 'payment_failed'));
  return { ...fixture, analytics: fixture.org + '/analytics', due, invoice, order, approved, payables, day: today() };
}
