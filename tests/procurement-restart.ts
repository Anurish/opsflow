import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { call, setup } from './procurement-fixture';

async function main() {
  const { procurement, owner, employee, manager, team, item, supplier } = await setup('Procurement restart');
  const request = await call<{ id: string; revision: number }>(employee, procurement + '/requisitions', 201, 'POST', {
    departmentId: team.id, supplierId: supplier!.id, justification: 'Verify that a pending approval survives a container restart.',
    deliveryDate: '2099-08-01', currency: 'USD', lines: [{ itemId: item!.id, quantity: '3', unitPrice: '25.015' }]
  });
  const detail = procurement + '/requisitions/' + request.id;
  await call(employee, detail + '/submit', 200, 'POST', { revision: request.revision });

  type Notices = { items: { eventId: string; requisitionId: string; action: string }[] };
  let notice: Notices['items'][number] | undefined;
  for (let attempt = 0; attempt < 30 && !notice; attempt++) {
    notice = (await call<Notices>(manager, procurement + '/notifications')).items.find(value => value.requisitionId === request.id);
    if (!notice) await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.ok(notice);
  await call(manager, procurement + '/notifications/' + notice.eventId + '/read', 200, 'POST');

  const snapshot = () => Promise.all([
    call(owner, procurement + '/budgets'), call(employee, detail), call(manager, procurement + '/approvals'),
    call(manager, procurement + '/notifications'), call(owner, procurement + '/audit')
  ]);
  const before = await snapshot();
  execFileSync(process.execPath, ['tests/restart.mjs'], { stdio: 'inherit' });
  assert.deepEqual(await snapshot(), before);
  const reloaded = await call<{ revision: number; permissions: { decide: string } }>(manager, detail);
  const decided = await call<{ status: string }>(manager, detail + '/decision', 200, 'POST', {
    revision: reloaded.revision, stageId: reloaded.permissions.decide, decision: 'APPROVE', comment: 'Approved after restart.'
  });
  assert.equal(decided.status, 'APPROVED');
  const budgets = await call<{ items: { reserved: string; committed: string }[] }>(owner, procurement + '/budgets');
  assert.equal(budgets.items[0].reserved, '0');
  assert.equal(budgets.items[0].committed, '75.045');
  console.log('Procurement restart verified: existing sessions, reserved funds, approval snapshots, audit history and read notifications persisted. The restored request could still be approved.');
}

void main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
