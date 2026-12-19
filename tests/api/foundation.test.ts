import { randomUUID } from 'node:crypto';
import request from 'supertest';

const api = request(process.env.TEST_API ?? 'http://localhost:4000');
const origin = process.env.TEST_ORIGIN ?? 'http://localhost:3000';
const demo = process.env.DEMO_PASSWORD;
const proof = { Origin: origin, 'X-OpsFlow-Request': '1' };
let owner: string;
let admin: string;
let employee: string;
let north: string;
let field: string;
let employeeId: string;
let fieldDepartment: string;
let departmentName: string;

async function login(role: string): Promise<string> {
  if (!demo) throw new Error('Set DEMO_PASSWORD to the local seeded password.');
  const result = await api.post('/api/auth/login').set(proof).send({ email: role + '@demo.opsflow.test', password: demo }).expect(200);
  expect(result.headers['set-cookie'][0]).toMatch(/HttpOnly/i);
  expect(result.headers['set-cookie'][0]).toMatch(/SameSite=Lax/i);
  return result.headers['set-cookie'][0].split(';')[0];
}

beforeAll(async () => {
  [owner, admin, employee] = await Promise.all(['owner', 'admin', 'employee'].map(login));
  const agent = await api.get('/api/auth/me').set('Cookie', owner).expect(200);
  north = agent.body.organizations.find((item: { organization: { name: string } }) => item.organization.name === 'Northline Supply').organization.id;
  field = agent.body.organizations.find((item: { organization: { name: string } }) => item.organization.name === 'Fieldwork Studio').organization.id;
  employeeId = (await api.get('/api/auth/me').set('Cookie', employee).expect(200)).body.user.id;
  departmentName = 'Scoped test ' + randomUUID().slice(0, 10);
  fieldDepartment = (await api.post('/api/organizations/' + field + '/departments').set(proof).set('Cookie', owner)
    .send({ name: departmentName }).expect(201)).body.id;
});

afterAll(async () => {
  if (fieldDepartment) await api.delete('/api/organizations/' + field + '/departments/' + fieldDepartment).set(proof).set('Cookie', owner).expect(200);
});

test('PostgreSQL and Redis are ready; protected records require a session', async () => {
  await api.get('/api/health').expect(200, { status: 'ok', database: 'up', redis: 'up' });
  await api.get('/api/organizations/' + north + '/members').expect(401);
});

test('CSRF, origin and DTO checks reject invalid mutations', async () => {
  await api.post('/api/organizations').set('Cookie', owner).send({ name: 'Test' }).expect(403);
  await api.post('/api/organizations').set({ ...proof, Origin: 'https://example.test' }).set('Cookie', owner).send({ name: 'Test' }).expect(403);
  await api.post('/api/organizations').set(proof).set('Cookie', owner).send({ name: ' ', roles: ['OWNER'] }).expect(400);
  await api.get('/api/organizations/' + north + '/members?limit=500').set('Cookie', owner).expect(400);
});

test('authentication attempts are rate limited per endpoint and client', async () => {
  for (let attempt = 0; attempt < 20; attempt++) {
    await api.post('/api/auth/register').set(proof).send({ name: '', email: 'invalid', password: 'short' }).expect(400);
  }
  const blocked = await api.post('/api/auth/register').set(proof).send({ name: '', email: 'invalid', password: 'short' }).expect(429);
  expect(blocked.headers['retry-after']).toBe('60');
});

test('tenant scope applies to reads, writes, switches and department relations', async () => {
  for (const endpoint of ['', '/departments', '/members', '/invitations']) {
    await api.get('/api/organizations/' + field + endpoint).set('Cookie', employee).expect(404);
  }
  await api.post('/api/organizations/' + field + '/switch').set(proof).set('Cookie', employee).expect(404);
  await api.patch('/api/organizations/' + north + '/departments/' + fieldDepartment).set(proof).set('Cookie', owner).send({ name: 'Wrong tenant' }).expect(404);
  await api.patch('/api/organizations/' + north + '/members/' + employeeId).set(proof).set('Cookie', owner)
    .send({ departmentId: fieldDepartment }).expect(404);
  const own = await api.get('/api/organizations/' + field + '/departments?search=' + encodeURIComponent(departmentName)).set('Cookie', owner).expect(200);
  expect(own.body.total).toBe(1);
  const other = await api.get('/api/organizations/' + north + '/departments?search=' + encodeURIComponent(departmentName)).set('Cookie', owner).expect(200);
  expect(other.body.total).toBe(0);
});

test('employees cannot write, admins cannot grant admin, and owners cannot be assigned or removed', async () => {
  const memberPath = '/api/organizations/' + north + '/members/';
  await api.patch(memberPath + employeeId).set(proof).set('Cookie', employee).send({ roles: ['ADMIN'] }).expect(403);
  await api.patch(memberPath + employeeId).set(proof).set('Cookie', admin).send({ roles: ['ADMIN'] }).expect(403);
  await api.patch(memberPath + employeeId).set(proof).set('Cookie', owner).send({ roles: ['OWNER'] }).expect(403);
  await api.patch(memberPath + employeeId).set(proof).set('Cookie', owner).send({ roles: null }).expect(400);
  const ownerId = (await api.get('/api/auth/me').set('Cookie', owner)).body.user.id;
  await api.delete(memberPath + ownerId).set(proof).set('Cookie', owner).expect(403);
  await api.post('/api/organizations/' + north + '/invitations').set(proof).set('Cookie', admin)
    .send({ email: 'privilege@demo.opsflow.test', roles: ['ADMIN'] }).expect(403);
});

test('a signed-out session cannot be replayed', async () => {
  const cookie = await login('employee');
  await api.get('/api/auth/me').set('Cookie', cookie).expect(200);
  await api.post('/api/auth/logout').set(proof).set('Cookie', cookie).expect(200);
  await api.get('/api/auth/me').set('Cookie', cookie).expect(401);
});
