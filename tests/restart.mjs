import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const origin = process.env.TEST_ORIGIN ?? 'http://localhost:3000';
const password = process.env.DEMO_PASSWORD;
if (!password) throw new Error('Set DEMO_PASSWORD to the seeded local password.');

const login = await fetch(origin + '/api/auth/login', {
  method: 'POST', headers: { Origin: origin, 'X-OpsFlow-Request': '1', 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'owner@demo.opsflow.test', password })
});
assert.equal(login.status, 200);
const cookie = login.headers.getSetCookie()[0].split(';')[0];

async function snapshot() {
  const me = await fetch(origin + '/api/auth/me', { headers: { Cookie: cookie, Connection: 'close' } });
  assert.equal(me.status, 200, 'the original session must still be accepted');
  const session = await me.json();
  const org = session.organizations.find(item => item.organization.name === 'Northline Supply').organization.id;
  const response = await fetch(origin + '/api/organizations/' + org + '/departments?limit=100', { headers: { Cookie: cookie, Connection: 'close' } });
  assert.equal(response.status, 200);
  return { session, departments: await response.json() };
}

const before = await snapshot();
execFileSync('docker', ['compose', 'restart', 'db', 'redis', 'api', 'web'], { stdio: 'inherit' });
execFileSync('docker', ['compose', 'up', '--no-build', '--wait', '--wait-timeout', '120', '-d'], { stdio: 'inherit' });
let ready = false;
for (let attempt = 0; attempt < 12 && !ready; attempt++) {
  try {
    const health = await fetch(origin + '/api/health', { headers: { Connection: 'close' }, signal: AbortSignal.timeout(2000) });
    ready = health.ok;
  } catch {
    // Host port forwarding can take longer to reconnect than the container healthcheck.
  }
  if (!ready) await new Promise(resolve => setTimeout(resolve, 500));
}
assert.ok(ready, 'the restarted application must be reachable from the host');
assert.deepEqual(await snapshot(), before);
console.log('Restart verified: original session, organization memberships, and department records persisted.');

function ageSession(header, mode) {
  const digest = createHash('sha256').update(header.slice(header.indexOf('=') + 1)).digest('hex');
  const timestamp = mode === 'rotate' ? '"rotatedAt" = now() - interval \'2 days\'' : '"expiresAt" = now() - interval \'1 hour\'';
  const sql = 'UPDATE "Session" SET ' + timestamp + ' WHERE "digest" = \'' + digest + '\';';
  execFileSync('docker', ['compose', 'exec', '-T', 'db', 'psql', '-U', 'opsflow', '-d', 'opsflow', '-v', 'ON_ERROR_STOP=1', '-q'], {
    input: sql, stdio: ['pipe', 'inherit', 'inherit']
  });
}

ageSession(cookie, 'rotate');
const renewed = await fetch(origin + '/api/auth/me', { headers: { Cookie: cookie, Connection: 'close' } });
assert.equal(renewed.status, 200);
const newCookie = renewed.headers.getSetCookie()[0].split(';')[0];
assert.notEqual(newCookie, cookie);
assert.equal((await fetch(origin + '/api/auth/me', { headers: { Cookie: cookie, Connection: 'close' } })).status, 401);
const logout = await fetch(origin + '/api/auth/logout', {
  method: 'POST', headers: { Cookie: cookie, Origin: origin, 'X-OpsFlow-Request': '1' }
});
assert.equal(logout.status, 200);
assert.equal((await fetch(origin + '/api/auth/me', { headers: { Cookie: newCookie } })).status, 401);
const another = await fetch(origin + '/api/auth/login', {
  method: 'POST', headers: { Origin: origin, 'X-OpsFlow-Request': '1', 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'owner@demo.opsflow.test', password })
});
assert.equal(another.status, 200);
const expiring = another.headers.getSetCookie()[0].split(';')[0];
ageSession(expiring, 'expire');
assert.equal((await fetch(origin + '/api/auth/me', { headers: { Cookie: expiring } })).status, 401);
console.log('Session rotation and expiry verified: stale cookies were rejected, logout revoked the rotated session, and expired cookies were rejected.');
