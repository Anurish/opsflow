import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export const origin = process.env.TEST_ORIGIN ?? 'http://localhost:3000';
const base = process.env.TEST_API ?? 'http://localhost:4000';
const mail = process.env.TEST_MAIL ?? 'http://localhost:8025';
export const password = 'Synthetic-procurement-fixture-42!';
export type Person = { name: string; email: string; cookie: string; id: string };
type Identified = { id: string; name: string };
type ResponseBody = { message?: string | string[] };

export async function endpoint<T = Record<string, unknown>>(path: string, cookie = '', method = 'GET', input?: unknown) {
  const response = await fetch(base + '/api' + path, {
    method, headers: { Origin: origin, 'X-OpsFlow-Request': '1', Cookie: cookie, Connection: 'close', 'Content-Type': 'application/json' },
    body: input === undefined ? undefined : JSON.stringify(input)
  });
  return { status: response.status, body: await response.json() as T & ResponseBody, cookie: response.headers.getSetCookie()[0]?.split(';')[0] };
}

export async function call<T>(person: Person, path: string, status = 200, method = 'GET', input?: unknown) {
  const response = await endpoint<T>(path, person.cookie, method, input);
  assert.equal(response.status, status, method + ' ' + path + ': ' + (response.body.message ?? response.status));
  return response.body;
}

async function mailToken(email: string, subject: string) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const response = await fetch(mail + '/api/v1/messages');
    const inbox = await response.json() as { messages?: { ID: string; Subject: string; To: { Address: string }[] }[] };
    const message = inbox.messages?.find(item => item.Subject === subject && item.To.some(person => person.Address === email));
    if (message) {
      const result = await fetch(mail + '/api/v1/message/' + message.ID);
      const item = await result.json() as { Text: string };
      const link = item.Text.split(/\s+/).find(text => text.startsWith(origin + '/'));
      const token = link && new URL(link).searchParams.get('token');
      if (token) return token;
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('Timed out waiting for a synthetic mailbox message: ' + subject);
}

async function createPerson(name: string) {
  const email = 'purchase-' + randomUUID() + '@demo.opsflow.test';
  assert.equal((await endpoint('/auth/register', '', 'POST', { name, email, password })).status, 201);
  const token = await mailToken(email, 'Verify your OpsFlow email');
  assert.equal((await endpoint('/auth/verify', '', 'POST', { token, password })).status, 200);
  const login = await endpoint('/auth/login', '', 'POST', { email, password });
  assert.equal(login.status, 200);
  assert.ok(login.cookie);
  const me = await endpoint<{ user: { id: string } }>('/auth/me', login.cookie);
  assert.equal(me.status, 200);
  return { id: me.body.user.id, cookie: login.cookie, email, name };
}

export async function setup(label: string, withRecords = true) {
  const [owner, employee, manager, finance] = await Promise.all([
    createPerson('Jordan Vale'), createPerson('Robin Park'), createPerson('Morgan Bell'), createPerson('Alex Ellis')
  ]);
  const organization = await call<Identified>(owner, '/organizations', 201, 'POST', { name: label + ' ' + randomUUID().slice(0, 5) });
  const org = '/organizations/' + organization.id;
  const other = await call<Identified>(employee, '/organizations', 201, 'POST', { name: 'Separate fixture ' + randomUUID().slice(0, 5) });
  const team = await call<Identified>(owner, org + '/departments', 201, 'POST', { name: 'Facilities' });
  const otherOrg = '/organizations/' + other.id;
  const otherDepartment = await call<Identified>(employee, otherOrg + '/departments', 201, 'POST', { name: 'Field Services' });
  const invitees = [['EMPLOYEE', employee], ['DEPARTMENT_MANAGER', manager], ['FINANCE_OFFICER', finance]] as const;
  for (const [role, person] of invitees) {
    await call(owner, org + '/invitations', 201, 'POST', { email: person.email, roles: [role] });
    const token = await mailToken(person.email, 'You have been invited to an OpsFlow workspace');
    await call(person, '/organizations/accept-invitation', 200, 'POST', { token });
    await call(owner, org + '/members/' + person.id, 200, 'PATCH', { departmentId: team.id });
  }
  const procurement = org + '/procurement';
  if (!withRecords) return { owner, employee, manager, finance, procurement, org, organization, team, other, otherDepartment };
  const supplier = await call<Identified>(owner, procurement + '/suppliers', 201, 'POST', supplierInput);
  const item = await call<Identified>(owner, procurement + '/catalogue', 201, 'POST', itemInput(supplier.id));
  const budget = await call<Identified>(owner, procurement + '/budgets', 201, 'POST', budgetInput(team.id));
  await call(owner, procurement + '/workflows', 201, 'POST', workflowInput(team.id));
  return { owner, employee, manager, finance, procurement, org, organization, team, other, otherDepartment, supplier, item, budget };
}

export const supplierInput = {
  name: 'Morrow Office Supply', taxIdentifier: 'TEST-US-2141', paymentTerms: 'Net 30', categories: ['Office equipment'],
  contacts: [{ name: 'Casey Lane', email: 'casey@example.test', phone: '+1 202 555 0108' }],
  addresses: [{ label: 'Warehouse', street: '420 Test Avenue', city: 'Portland', region: 'OR', postalCode: '97035', country: 'United States' }],
  status: 'ACTIVE'
};
export const itemInput = (supplierId: string) => ({
  name: 'Mobile storage cart', sku: 'MOB-CART-40', kind: 'PRODUCT', category: 'Storage', description: 'Lockable three-tier supply cart',
  unit: 'each', unitPrice: '30.001', currency: 'USD', active: true, supplierIds: [supplierId]
});
export const budgetInput = (departmentId: string) => ({
  departmentId, label: 'FY 2099 facilities', periodStart: '2099-01-01', periodEnd: '2099-12-31', currency: 'USD', allocated: '1000'
});
export const workflowInput = (departmentId: string, expectedVersion = 0, minimum = '100') => ({
  departmentId, currency: 'USD', expectedVersion, rules: [
    { label: 'Department review', role: 'DEPARTMENT_MANAGER', scope: 'DEPARTMENT', minimum: '0' },
    { label: 'Finance review', role: 'FINANCE_OFFICER', scope: 'ORGANIZATION', minimum }
  ]
});
