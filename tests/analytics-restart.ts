import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { reportingData, until } from './analytics-fixture';
import { call } from './procurement-fixture';

async function main() {
  const fixture = await reportingData('Analytics restart');
  const notices = () => call<{ items: { eventId: string; action: string }[]; unread: number }>(
    fixture.finance, fixture.procurement + '/notifications');
  const delivered = await until(notices, result => result.items.some(item => item.action === 'payment_failed'));
  const event = delivered.items.find(item => item.action === 'payment_failed')!;
  await call(fixture.finance, fixture.procurement + '/notifications/' + event.eventId + '/read', 200, 'POST');
  const snapshot = () => Promise.all([notices(), call(fixture.owner, fixture.analytics + '/dashboard'),
    call(fixture.owner, fixture.analytics + '/audit?action=payment_successful'), call(fixture.finance, fixture.analytics + '/reports/ageing')]);
  const before = await snapshot();
  execFileSync(process.execPath, ['--import', 'tsx', 'tests/payables-restart.ts'], { stdio:'inherit', timeout:100000 });
  assert.deepEqual(await snapshot(), before);
  console.log('Analytics restart verified: dashboard, aged payables, audit history and notification read state persisted.');
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
