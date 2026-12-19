import { io, type Socket } from 'socket.io-client';
import { reportingData, until } from '../analytics-fixture';
import { call, origin, type Person } from '../procurement-fixture';
import { draftPurchase } from '../purchasing-fixture';

const base = process.env.TEST_API ?? 'http://localhost:4000';
let fixture: Awaited<ReturnType<typeof reportingData>>;
beforeAll(async () => { fixture = await reportingData('Analytics API', true); }, 65000);
const money = (value: string) => value.replace(/\.0+$/, '');
type Row = Record<string, string | number>;
type Table = { items: Row[]; total: number };
type Dashboard = { spend: Row[] | null; balances: Row[]; invoices: Row[]; payments: Row[] | null; counts: Row; reports: string[] };
const report = (name: string) => call<Table>(fixture.finance, fixture.analytics + '/reports/' + name);
const socket = (person: Person, organizationId: string) => io(base, { path: '/api/realtime', addTrailingSlash: false, transports: ['websocket'],
  auth: { organizationId }, extraHeaders: { Origin: origin, Cookie: person.cookie }, forceNew: true, reconnection: false, timeout: 3000 });
const opened = (client: Socket) => {
  if (client.connected) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    client.once('connect', resolve).once('connect_error', reject);
  });
};
const noticePath = () => fixture.procurement + '/notifications';
type Inbox = { items: { eventId: string; action: string; requisitionId: string; linkAllowed: boolean; readAt: string | null }[]; unread: number };

test('aggregates actual financial and operational records with date, department and supplier scope', async () => {
  const target = fixture.analytics + '/dashboard';
  const data = await call<Dashboard>(fixture.owner, target);
  expect(data.spend?.map(row => [row.currency, money(String(row.spent))])).toEqual([['USD','25']]);
  const balance = data.balances.find(row => row.currency === 'USD')!;
  expect(Object.fromEntries(Object.entries(balance).map(([key, value]) => [key, money(String(value))])))
    .toMatchObject({ currency:'USD', allocated:'1100', spent:'25', committed:'25', reserved:'0', available:'1050' });
  expect(data.counts).toMatchObject({ orders:0, deliveries:0, lowStock:1 });
  expect(data.invoices.map(row => [row.currency, money(String(row.outstanding)), money(String(row.overdue)), row.overdueCount])).toEqual([['USD','15','15',1]]);
  expect(data.payments?.map(row => row.status).sort()).toEqual(['FAILED','SUCCESSFUL']);
  const filtered = await call<Dashboard>(fixture.finance, target + '?departmentId=' + fixture.team.id + '&supplierId=' + fixture.supplier!.id +
    '&from=' + fixture.day + '&to=' + fixture.day);
  expect(filtered.spend).toEqual(data.spend);
  expect(filtered.invoices).toEqual([]);
  expect((await call<Dashboard>(fixture.finance, target + '?to=2001-01-01')).spend).toEqual([]);
  expect((await call<Dashboard>(fixture.finance, target + '?supplierId=' + fixture.other.id)).spend).toEqual([]);
  const employee = await call<Dashboard>(fixture.employee, target);
  expect(employee.spend).toBeNull();
  expect(employee.payments).toBeNull();
  expect(employee.reports).toEqual(['budgets']);
  expect(data.balances.map(row => [row.currency, money(String(row.available))]).sort()).toEqual([['EUR','230'],['USD','1050']]);
  await call(fixture.employee, fixture.analytics + '/reports/spending', 403);
  await call(fixture.finance, '/organizations/' + fixture.other.id + '/analytics/dashboard', 404);
});

test('provides accurate reports and protected exports including CSV formula handling', async () => {
  expect((await report('spending')).items).toEqual([expect.objectContaining({ month: fixture.day.slice(0,7), currency: 'USD' })]);
  expect((await report('budgets')).items).toEqual(expect.arrayContaining([
    expect.objectContaining({ department:'Facilities', currency:'USD' }), expect.objectContaining({ department:'Facilities', currency:'EUR' })
  ]));
  expect((await report('suppliers')).items).toEqual([expect.objectContaining({ supplier:'=Warehouse Supply', orders:1, complete:1, onTime:1 })]);
  expect((await call<Table>(fixture.manager, fixture.analytics + '/reports/approvals')).items)
    .toEqual([expect.objectContaining({ count:1 })]);
  expect((await report('approvals')).items).toEqual([]);
  const inventory = (await report('inventory')).items[0];
  expect(money(String(inventory.quantity))).toBe('2');
  expect(inventory.status).toBe('Low stock');
  expect(money(String((await report('movements')).items[0].delta))).toBe('2');
  expect((await report('ageing')).items.map(row => row.bucket)).toEqual(['Current','1-30','31-60','61-90','Over 90']);
  expect(money(String((await report('ageing')).items[2].outstanding))).toBe('15');
  expect((await report('reconciliation')).items).toEqual(expect.arrayContaining([
    expect.objectContaining({ status:'SUCCESSFUL', reconciliation:'Reconciled', count:1 }),
    expect.objectContaining({ status:'FAILED', reconciliation:'Unreconciled', count:1 })
  ]));
  const download = (person: Person, name: string, format: string) => fetch(base + '/api' + fixture.analytics + '/reports/' + name + '/export/' + format,
    { headers: { Cookie: person.cookie, Origin: origin }, signal: AbortSignal.timeout(5000) });
  const csv = await download(fixture.finance, 'suppliers', 'csv');
  expect(csv.status).toBe(200);
  expect(await csv.text()).toMatch(/"'=Warehouse Supply","USD","25(?:\.0+)?","1","1","1"/);
  const pdf = await download(fixture.finance, 'budgets', 'pdf');
  expect(pdf.status).toBe(200);
  expect(pdf.headers.get('content-type')).toBe('application/pdf');
  const bytes = Buffer.from(await pdf.arrayBuffer());
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(bytes.length).toBeGreaterThan(2000);
  expect((await download(fixture.employee, 'spending', 'pdf')).status).toBe(403);
});

test('persists recipient-only notifications through reconnect, with authenticated sockets and unread controls', async () => {
  const manager = socket(fixture.manager, fixture.organization.id);
  const finance = socket(fixture.finance, fixture.organization.id);
  const other = socket(fixture.employee, fixture.other.id);
  const denied = socket(fixture.manager, fixture.other.id);
  let financeSignals = 0;
  let otherSignals = 0;
  finance.on('notifications:changed', () => { financeSignals++; });
  other.on('notifications:changed', () => { otherSignals++; });
  try {
    await expect(opened(denied)).rejects.toThrow('Workspace connection unavailable');
    await Promise.all([opened(manager), opened(finance), opened(other)]);
    const before = await call<Inbox>(fixture.manager, noticePath());
    const draft = await draftPurchase(fixture, '1', '15');
    const event = new Promise<unknown[]>(resolve => manager.once('notifications:changed', (...args: unknown[]) => resolve(args)));
    const result = await call<{ revision: number }>(fixture.employee, fixture.procurement + '/requisitions/' + draft.id + '/submit', 200,
      'POST', { revision: draft.revision });
    await expect(Promise.race([event, new Promise(resolve => setTimeout(() => resolve('timeout'), 7000).unref())])).resolves.toEqual([]);
    const inbox = await call<Inbox>(fixture.manager, noticePath());
    const received = inbox.items.find(item => item.requisitionId === draft.id);
    expect(received).toMatchObject({ action:'approval_required', linkAllowed:true, readAt:null });
    expect(inbox.unread).toBe(before.unread + 1);
    expect(financeSignals).toBe(0);
    expect(otherSignals).toBe(0);
    const second = await draftPurchase(fixture, '1', '10');
    manager.disconnect();
    await call(fixture.employee, fixture.procurement + '/requisitions/' + second.id + '/submit', 200, 'POST', { revision: second.revision });
    await until(() => call<Inbox>(fixture.manager, noticePath()), data => data.items.some(item => item.requisitionId === second.id));
    manager.connect();
    await opened(manager);
    const caughtUp = await call<Inbox>(fixture.manager, noticePath());
    expect(caughtUp.items.filter(item => item.requisitionId === second.id)).toHaveLength(1);
    await call(fixture.manager, noticePath() + '/' + received!.eventId + '/read', 200, 'POST');
    expect((await call<{ unread: number }>(fixture.manager, noticePath() + '/unread')).unread).toBe(caughtUp.unread - 1);
    await call(fixture.finance, noticePath() + '/' + received!.eventId + '/read', 404, 'POST');
    await call(fixture.employee, fixture.procurement + '/requisitions/' + draft.id + '/cancel', 200, 'POST', { revision: result.revision });
    const history = await call<Inbox>(fixture.manager, noticePath());
    expect(history.items.find(item => item.eventId === received!.eventId)).toMatchObject({ linkAllowed:false });
  } finally { [manager, finance, other, denied].forEach(client => client.disconnect()); }
});

test('returns redacted append-only audit history with actor, timestamps and financial changes', async () => {
  type Audit = { id: string; actorName: string; action: string; createdAt: string; correlationId: string; before: Row; after: Row; details: Row };
  const url = fixture.analytics + '/audit';
  const found = await call<{ items: Audit[] }>(fixture.owner, url + '?entity=budget&action=allocation_changed&from=' + fixture.day);
  expect(found.items).toEqual([expect.objectContaining({ actorName: fixture.owner.name, action:'allocation_changed',
    correlationId: expect.stringMatching(/^[0-9a-f-]{36}$/), createdAt:expect.stringContaining(fixture.day),
    before:{ allocated:'1000' }, after:{ allocated:'1100' } })]);
  const invoices = await call<{ items: Audit[] }>(fixture.owner, url + '?search=invoice%20approved');
  expect(invoices.items).toEqual([expect.objectContaining({ before:{ status:'MATCHED' }, after:{ status:'APPROVED' } })]);
  expect(JSON.stringify(invoices)).not.toContain('Synthetic review private detail');
  const payment = await call<{ items: Audit[] }>(fixture.owner, url + '?action=payment_successful');
  expect(payment.items[0].details).not.toHaveProperty('reference');
  expect(payment.items[0].after).toMatchObject({ paid:'10', status:'SUCCESSFUL' });
  const authorization = await call<{ items: Audit[] }>(fixture.owner, url + '?action=payment_authorized');
  expect(authorization.items.some(item => item.correlationId === payment.items[0].correlationId)).toBe(true);
  await call(fixture.employee, url, 403);
  await call(fixture.owner, url + '/' + found.items[0].id, 404, 'DELETE');
  await call(fixture.owner, url, 404, 'POST', {});
});
