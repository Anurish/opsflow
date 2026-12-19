import assert from 'node:assert/strict';

const api = process.env.TEST_API ?? 'http://localhost:4000';
const origin = process.env.TEST_ORIGIN ?? 'http://localhost:3000';
const body = JSON.stringify({ name: '', email: 'invalid', password: 'short' });
const headers = { Origin: origin, 'X-OpsFlow-Request': '1', 'Content-Type': 'application/json' };

for (let attempt = 0; attempt < 20; attempt++) {
  const response = await fetch(api + '/api/auth/register', { method: 'POST', headers, body });
  assert.equal(response.status, 400, 'attempt ' + (attempt + 1) + ' should reach request validation');
}
const blocked = await fetch(api + '/api/auth/register', { method: 'POST', headers, body });
assert.equal(blocked.status, 429, 'attempt 21 must be rate limited');
assert.equal(blocked.headers.get('retry-after'), '60');
console.log('Authentication rate limit verified: requests 1–20 reach validation; request 21 returns 429.');
