import { call, endpoint, setup, supplierInput, itemInput, workflowInput, budgetInput, type Person } from '../procurement-fixture';

type Request = { id: string; status: string; revision: number; total: string };
type Run = { round: number; outcome: string | null; workflow: { version: number }; snapshot: { justification: string };
  stages: { id: string; label: string; decision: string | null; decidedAt: string | null; comment: string | null }[] };
type Detail = Request & { permissions: { decide: string | null }; submissions: Run[] };
type Listing<T> = { items: T[]; total: number };
type Balances = { allocated: string; reserved: string; committed: string; spent: string; available: string };
type Notice = { eventId: string; requisitionId: string; action: string; readAt: string | null };
let fixture: Awaited<ReturnType<typeof setup>>;

beforeAll(async () => { fixture = await setup('Procurement API'); }, 60000);

function draftInput(unitPrice = '60', justification = 'Replace shared equipment used for facilities maintenance.') {
  return { departmentId: fixture.team.id, supplierId: fixture.supplier!.id, justification, deliveryDate: '2099-06-15', currency: 'USD',
    lines: [{ itemId: fixture.item!.id, quantity: '1', unitPrice }] };
}
const path = (id = '') => fixture.procurement + '/requisitions' + (id && '/' + id);
const get = (person: Person, request: Request) => call<Detail>(person, path(request.id));
const draft = (total?: string) => call<Request>(fixture.employee, path(), 201, 'POST', draftInput(total));
const submit = (request: Request) => call<Request>(fixture.employee, path(request.id) + '/submit', 200, 'POST', { revision: request.revision });
const decide = (person: Person, request: Detail, decision: string, comment: string) => call<Request>(person, path(request.id) + '/decision', 200, 'POST',
  { revision: request.revision, stageId: request.permissions.decide, decision, comment });
async function balances() {
  const result = await call<Listing<Balances>>(fixture.owner, fixture.procurement + '/budgets');
  return result.items[0];
}
async function notification(person: Person, id: string, action: string) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const result = await call<Listing<Notice>>(person, fixture.procurement + '/notifications?limit=100');
    const matching = result.items.filter(item => item.requisitionId === id && item.action === action);
    if (matching.length) {
      expect(matching).toHaveLength(1);
      return matching[0];
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('Timed out waiting for ' + action);
}

test('supplier directory supports tenant-scoped uniqueness, CRUD, filtering and archival', async () => {
  const { owner, employee, procurement, other } = fixture;
  const scope = procurement + '/suppliers';
  await call(owner, scope, 409, 'POST', { ...supplierInput, name: supplierInput.name.toUpperCase(), taxIdentifier: 'DIFFERENT' });
  await call(owner, scope, 409, 'POST', { ...supplierInput, name: 'Different company' });
  await call(employee, scope, 403, 'POST', { ...supplierInput, name: 'Unauthorized supplier' });
  const item = await call<{ id: string }>(owner, scope, 201, 'POST', { ...supplierInput, name: 'Acorn Trade', taxIdentifier: 'ACORN-10' });
  await call(owner, scope + '/' + item.id, 200, 'PATCH', { ...supplierInput, name: 'Acorn Trade', taxIdentifier: 'ACORN-10', status: 'SUSPENDED' });
  const filtered = await call<Listing<{ id: string; status: string }>>(owner, scope + '?status=SUSPENDED&search=acorn&category=Office%20equipment&sort=status&order=desc&page=1&limit=1');
  expect(filtered).toMatchObject({ items: [{ id: item.id, status: 'SUSPENDED' }], total: 1 });
  const detail = await call<typeof supplierInput>(owner, scope + '/' + item.id);
  expect(detail.contacts).toEqual(supplierInput.contacts);
  expect(detail.addresses).toEqual(supplierInput.addresses);
  await call(owner, scope + '/' + item.id, 200, 'DELETE');
  expect((await call<Listing<{ id: string }>>(owner, scope + '?archived=true')).items.map(row => row.id)).toContain(item.id);
  await call(employee, '/organizations/' + other.id + '/procurement/suppliers/' + item.id, 404);
  await call(employee, '/organizations/' + other.id + '/procurement/suppliers', 201, 'POST', supplierInput);
});

test('catalogue and budget constraints enforce tenant relationships, status and fiscal periods', async () => {
  const { owner, employee, procurement, team, other, otherDepartment } = fixture;
  await call(owner, procurement + '/catalogue', 409, 'POST', itemInput(fixture.supplier!.id));
  await call(employee, '/organizations/' + other.id + '/procurement/catalogue', 404, 'POST', itemInput(fixture.supplier!.id));
  const service = await call<{ id: string }>(owner, procurement + '/catalogue', 201, 'POST',
    { ...itemInput(fixture.supplier!.id), sku: 'LAB-10', name: 'Installation labour', kind: 'SERVICE', unit: 'hour' });
  await call(owner, procurement + '/catalogue/' + service.id, 200, 'PATCH',
    { ...itemInput(fixture.supplier!.id), sku: 'LAB-10', name: 'Installation labour', kind: 'SERVICE', unit: 'hour', active: false });
  const listing = await call<Listing<{ id: string }>>(employee, procurement + '/catalogue?kind=SERVICE&active=false');
  expect(listing.items[0].id).toBe(service.id);
  await call(owner, procurement + '/budgets', 409, 'POST', { ...budgetInput(team.id), periodStart: '2099-09-01' });
  await call(owner, procurement + '/budgets', 404, 'POST', budgetInput(otherDepartment.id));
  await call(employee, procurement + '/budgets', 403, 'POST', budgetInput(team.id));
  await call(employee, procurement + '/workflows', 403, 'POST', workflowInput(team.id, 1));
  await call(employee, path(), 403, 'POST', { ...draftInput(), departmentId: otherDepartment.id });
  await call(employee, path(), 400, 'POST', { ...draftInput(), lines: [{ itemId: service.id, quantity: '1', unitPrice: '2' }] });
  await call(employee, path(), 400, 'POST', { ...draftInput(), lines: [{ itemId: fixture.item!.id, quantity: '1', unitPrice: 12.5 }] });
});

test('line totals round once after the full decimal multiplication', async () => {
  const input = draftInput('99999999.9901');
  input.lines[0].quantity = '999999.995';
  const request = await call<Request>(fixture.employee, path(), 201, 'POST', input);
  expect(request.total).toBe('99999999490100');
});

test('sequential threshold approval, state races, exact budget commitment and durable notifications', async () => {
  const { owner, employee, manager, finance, procurement } = fixture;
  const input = draftInput('30.001');
  input.lines[0].quantity = '2.333';
  input.lines.push({ itemId: fixture.item!.id, quantity: '1', unitPrice: '30.0077' });
  const request = await call<Request>(employee, path(), 201, 'POST', input);
  expect(request).toMatchObject({ total: '100', status: 'DRAFT' });
  const pending = await submit(request);
  expect(pending.status).toBe('PENDING_APPROVAL');
  expect(await balances()).toMatchObject({ allocated: '1000', reserved: '100', committed: '0', spent: '0', available: '900' });
  const managerInbox = await call<Listing<Request>>(manager, procurement + '/approvals');
  expect(managerInbox.items.find(item => item.id === request.id)).toBeTruthy();
  expect((await call<Listing<Request>>(finance, procurement + '/approvals')).total).toBe(0);
  const approval = await get(manager, request);
  expect(approval.submissions[0].stages).toHaveLength(2);
  const currentStage = approval.permissions.decide;
  const decision = { revision: pending.revision, stageId: currentStage, decision: 'APPROVE', comment: 'Department need confirmed.' };
  await call(owner, fixture.org + '/members/' + employee.id, 200, 'PATCH', { roles: ['EMPLOYEE', 'DEPARTMENT_MANAGER'] });
  expect((await call<Listing<Request>>(employee, procurement + '/approvals')).items).toHaveLength(0);
  await call(employee, path(request.id) + '/decision', 403, 'POST', decision);
  await call(owner, fixture.org + '/members/' + employee.id, 200, 'PATCH', { roles: ['EMPLOYEE'] });
  await call(owner, path(request.id) + '/decision', 403, 'POST', decision);
  await call(finance, path(request.id) + '/decision', 404, 'POST', decision);
  await call(employee, path(request.id), 409, 'PATCH', { ...input, revision: pending.revision });
  const managerNotice = await notification(manager, request.id, 'approval_required');
  await call(employee, procurement + '/notifications/' + managerNotice.eventId + '/read', 200, 'POST');
  expect((await notification(manager, request.id, 'approval_required')).readAt).toBeNull();
  await call(manager, procurement + '/notifications/' + managerNotice.eventId + '/read', 200, 'POST');
  expect((await notification(manager, request.id, 'approval_required')).readAt).not.toBeNull();

  const results = await Promise.all([1, 2].map(() => endpoint(path(request.id) + '/decision', manager.cookie, 'POST', decision)));
  expect(results.map(item => item.status).sort()).toEqual([200, 409]);
  expect((await balances()).reserved).toBe('100');
  await notification(finance, request.id, 'approval_required');
  const financial = await get(finance, request);
  const approved = await decide(finance, financial, 'APPROVE', 'Funding confirmed.');
  expect(approved.status).toBe('APPROVED');
  expect(await balances()).toMatchObject({ reserved: '0', committed: '100', spent: '0', available: '900' });
  await notification(employee, request.id, 'approved');
  const final = await get(employee, request);
  expect(final.submissions[0].stages.map(item => item.decision)).toEqual(['APPROVE', 'APPROVE']);
  expect(final.submissions[0].stages.every(item => item.decidedAt)).toBe(true);
  await call(employee, path(request.id) + '/cancel', 409, 'POST', { revision: approved.revision });
  await call(employee, '/organizations/' + fixture.other.id + '/procurement/requisitions/' + request.id, 404);
  const history = await call<Listing<{ entityId: string; action: string }>>(owner, procurement + '/audit?limit=100');
  expect(history.items.filter(item => item.entityId === request.id).map(item => item.action)).toEqual(
    expect.arrayContaining(['draft_created', 'submitted', 'pending_approval', 'stage_approved', 'approved'])
  );
});

test('rejection and cancellation release reservations, and occupied funds cannot be removed', async () => {
  const pending = await submit(await draft('800'));
  await call(fixture.finance, fixture.procurement + '/budgets/' + fixture.budget!.id, 409, 'PATCH', { allocated: '899.9999' });
  const rejected = await decide(fixture.manager, await get(fixture.manager, pending), 'REJECT', 'The asset is no longer needed.');
  expect(rejected.status).toBe('REJECTED');
  expect(await balances()).toMatchObject({ reserved: '0', committed: '100', available: '900' });
  const cancellable = await submit(await draft('85.125'));
  expect((await balances()).reserved).toBe('85.125');
  await call(fixture.employee, path(cancellable.id) + '/cancel', 200, 'POST', { revision: cancellable.revision });
  expect(await balances()).toMatchObject({ reserved: '0', available: '900' });
  const oversized = await draft('900.0001');
  const failure = await call(fixture.employee, path(oversized.id) + '/submit', 409, 'POST', { revision: oversized.revision });
  expect(failure.message).toContain('Insufficient');
  expect((await get(fixture.employee, oversized)).status).toBe('DRAFT');
});

test('concurrent submissions cannot over-reserve a fiscal budget', async () => {
  const requests = await Promise.all([draft('600.0125'), draft('600.0125')]);
  const results = await Promise.all(requests.map(item =>
    endpoint<Request>(path(item.id) + '/submit', fixture.employee.cookie, 'POST', { revision: item.revision })
  ));
  expect(results.map(item => item.status).sort()).toEqual([200, 409]);
  const winner = results.find(item => item.status === 200)!.body;
  expect(await balances()).toMatchObject({ reserved: '600.0125', available: '299.9875' });
  await call(fixture.employee, path(winner.id) + '/cancel', 200, 'POST', { revision: winner.revision });
  expect((await balances()).reserved).toBe('0');
});

test('request changes and resubmission preserve the old rule version, snapshot and decisions', async () => {
  const { owner, manager, employee, procurement, team } = fixture;
  const initial = await submit(await draft('120'));
  await call(owner, procurement + '/workflows', 201, 'POST', workflowInput(team.id, 1, '150'));
  await call(owner, procurement + '/workflows', 409, 'POST', workflowInput(team.id, 1, '999'));
  const first = await get(manager, initial);
  expect(first.submissions[0].workflow.version).toBe(1);
  expect(first.submissions[0].stages).toHaveLength(2);
  const changed = await decide(manager, first, 'REQUEST_CHANGES', 'Attach the latest estimate.');
  expect(changed.status).toBe('CHANGES_REQUESTED');
  expect((await balances()).reserved).toBe('0');

  const edited = await call<Request>(employee, path(initial.id), 200, 'PATCH',
    { ...draftInput('120', 'Latest estimate from the selected supplier.'), revision: changed.revision });
  const pending = await submit(edited);
  const details = await get(manager, pending);
  expect(details.submissions.map(item => [item.workflow.version, item.stages.length])).toEqual([[2, 1], [1, 2]]);
  expect(details.submissions[1]).toMatchObject({ outcome: 'CHANGES_REQUESTED',
    snapshot: { justification: draftInput().justification }, stages: [{ comment: 'Attach the latest estimate.' }, { comment: null }] });
  expect((await decide(manager, details, 'APPROVE', '')).status).toBe('APPROVED');
  expect(await balances()).toMatchObject({ reserved: '0', committed: '220', available: '780' });
});
