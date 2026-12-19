import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { call } from './procurement-fixture';
import { createOrder, draftPurchase, issueOrder, receiptInput, setupPurchasing, submitPurchase, today } from './purchasing-fixture';

async function main() {
  const fixture = await setupPurchasing('Payables restart');
  const order = await issueOrder(fixture, await createOrder(fixture, await submitPurchase(fixture, await draftPurchase(fixture, '2', '25'))));
  await call(fixture.finance, fixture.base + '/orders/' + order.id + '/receipts', 201, 'POST', receiptInput(fixture, 'Restart delivery', '2'));
  const base = fixture.org + '/payables';
  const invoice = await call<{ id: string; revision: number }>(fixture.finance, base + '/invoices', 201, 'POST', {
    orderId: order.id, number: 'INVOICE-RESTART', invoiceDate: today(), dueDate: today(), currency: 'USD', tax: '0', discount: '0',
    lines: [{ position: 0, quantity: '2', unitPrice: '25' }]
  });
  const path = base + '/invoices/' + invoice.id;
  const matched = await call<{ revision: number }>(fixture.finance, path + '/action', 200, 'POST', { action: 'match', revision: invoice.revision, reason: '' });
  await call(fixture.finance, path + '/action', 200, 'POST', { action: 'approve', revision: matched.revision, reason: 'Receipt matched before restart.' });
  const input = { amount: '20', reason: 'Verify simulated payment persists.', requestKey: randomUUID(), simulateFailure: false };
  const payment = await call<{ id: string }>(fixture.finance, path + '/payments', 201, 'POST', input);
  const list = () => call<{ items: { id: string; status: string }[] }>(fixture.finance, base + '/payments');
  let settled = false;
  for (let attempt = 0; attempt < 36 && !settled; attempt++) {
    settled = (await list()).items.some(item => item.id === payment.id && item.status === 'SUCCESSFUL');
    if (!settled) await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.ok(settled);
  const snapshot = () => Promise.all([call(fixture.finance, path), list(), call(fixture.owner, fixture.procurement + '/budgets')]);
  const before = await snapshot();
  execFileSync(process.execPath, ['--import', 'tsx', 'tests/purchasing-restart.ts'], { stdio: 'inherit' });
  assert.deepEqual(await snapshot(), before);
  assert.equal((await call<{ id: string }>(fixture.finance, path + '/payments', 201, 'POST', input)).id, payment.id);
  const reconciled = await call<{ reconciledAt: string | null }>(fixture.finance, base + '/payments/' + payment.id + '/reconcile', 200, 'POST');
  assert.ok(reconciled.reconciledAt);
  const after = await call<{ paid: string; outstanding: string }>(fixture.finance, path);
  assert.equal(after.paid, '20');
  assert.equal(after.outstanding, '30');
  console.log('Payables restart verified: the recognition, partial settlement, replay key and simulator record persisted. Reconciliation succeeded after restart.');
}

void main().catch(error => { console.error(error); process.exitCode = 1; });
