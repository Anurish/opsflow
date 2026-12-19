import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { call } from './procurement-fixture';
import { createOrder, draftPurchase, issueOrder, receiptInput, setupPurchasing, submitPurchase, type Order } from './purchasing-fixture';

async function main() {
  const fixture = await setupPurchasing('Purchasing restart');
  const order = await issueOrder(fixture, await createOrder(fixture, await submitPurchase(fixture, await draftPurchase(fixture, '4', '10.005'))));
  const path = fixture.base + '/orders/' + order.id;
  const request = receiptInput(fixture, 'Receipt before restart', '2', '1');
  const first = await call<{ id: string }>(fixture.finance, path + '/receipts', 201, 'POST', request);
  const snapshot = () => Promise.all([
    call(fixture.employee, path), call(fixture.finance, path + '/receipts'), call(fixture.finance, fixture.base + '/inventory'),
    call(fixture.finance, fixture.base + '/movements'), call(fixture.owner, fixture.procurement + '/budgets')
  ]);
  const before = await snapshot();
  execFileSync(process.execPath, ['--import', 'tsx', 'tests/procurement-restart.ts'], { stdio: 'inherit' });
  assert.deepEqual(await snapshot(), before);
  assert.equal((await call<{ id: string }>(fixture.finance, path + '/receipts', 201, 'POST', request)).id, first.id);
  await call(fixture.finance, path + '/receipts', 201, 'POST', receiptInput(fixture, 'Receipt after restart', '1'));
  const complete = await call<Order>(fixture.owner, path);
  assert.equal(complete.status, 'RECEIVED');
  assert.equal(complete.receivedValue, '30.015');
  const closed = await call<Order>(fixture.owner, path + '/transition', 200, 'POST', {
    action: 'close', revision: complete.revision, reason: 'Damaged stock will not be replaced.'
  });
  assert.equal(closed.releasedValue, '10.005');
  console.log('Purchasing restart verified: order, partial receipt, commitment and movement ledger persisted. Replaying the receipt did not add stock.');
}

void main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
