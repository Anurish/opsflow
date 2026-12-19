import { createHmac, randomUUID } from 'node:crypto';
import { call, endpoint, origin } from '../procurement-fixture';
import { createOrder, draftPurchase, issueOrder, receiptInput, setupPurchasing, submitPurchase, today,
  type Order, type PurchaseFixture } from '../purchasing-fixture';

type Invoice = { id: string; number: string; status: string; revision: number; total: string; paid: string; outstanding: string;
  matchReport: { rows: { issues: string[] }[] }; postings: { kind: string; expenditureDelta: string }[] };
type Payment = { id: string; status: string; reconciledAt: string | null; attempts: { id: string; reference: string; status: string;
  simulator: { eventId: string; status: string } }[] };
type List<T> = { items: T[]; total: number };
let fixture: PurchaseFixture;
let base: string;
let order: Order;
let approved: Invoice;

beforeAll(async () => {
  fixture = await setupPurchasing('Payables API');
  base = fixture.org + '/payables';
  order = await issueOrder(fixture, await createOrder(fixture, await submitPurchase(fixture, await draftPurchase(fixture, '10', '10'))));
  await call(fixture.finance, fixture.base + '/orders/' + order.id + '/receipts', 201, 'POST', receiptInput(fixture, 'AP warehouse receipt', '8', '1', '1'));
}, 60000);

const invoiceUrl = (invoice: Invoice) => base + '/invoices/' + invoice.id;
const details = (invoice: Invoice) => call<Invoice>(fixture.finance, invoiceUrl(invoice));
function draft(number: string, quantity: string, price = '10', purchase = order, position = 0) {
  return { orderId: purchase.id, number, invoiceDate: today(), dueDate: today(), currency: 'USD', tax: '0', discount: '0',
    lines: [{ position, quantity, unitPrice: price }] };
}
async function apply(invoice: Invoice, action: string, person = fixture.finance, expected = 200) {
  const current = await details(invoice);
  return call<Invoice>(person, invoiceUrl(invoice) + '/action', expected, 'POST', { action, revision: current.revision, reason: 'Reviewed financial evidence.' });
}
async function budget() {
  const value = await call<List<{ committed: string; spent: string; available: string }>>(fixture.owner, fixture.procurement + '/budgets');
  return value.items[0];
}
const paymentInput = (amount: string, simulateFailure = false) => ({
  amount, simulateFailure, requestKey: randomUUID(), reason: 'Synthetic accounts payable authorization.'
});
async function waitPayment(id: string, status: string) {
  for (let attempt = 0; attempt < 35; attempt++) {
    const list = await call<List<Payment>>(fixture.finance, base + '/payments?limit=100');
    const payment = list.items.find(item => item.id === id);
    if (payment?.status === status) return payment;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('Payment did not reach ' + status);
}

test('matches accepted receipts, rejects overbilling, and keeps price exceptions out of payment eligibility', async () => {
  const openPath = base + '/invoices';
  await call(fixture.employee, openPath, 403);
  await call(fixture.employee, openPath, 403, 'POST', draft('INV-UNAUTH', '1'));
  await call(fixture.owner, openPath, 400, 'POST', { ...draft('INV-CHARGE', '1'), lines: [{ position: 1, quantity: '1', unitPrice: '4' }] });
  const matched = await call<Invoice>(fixture.owner, openPath, 201, 'POST', draft('Invoice-100', '6'));
  await call(fixture.owner, openPath, 409, 'POST', draft('invoice-100', '2'));
  const first = await apply(matched, 'match');
  expect(first.status).toBe('MATCHED');
  await apply(first, 'approve', fixture.owner, 403);
  const excess = await call<Invoice>(fixture.finance, openPath, 201, 'POST', draft('INV-OVER', '3'));
  expect((await apply(excess, 'match')).status).toBe('DISPUTED');
  expect((await details(excess)).matchReport.rows[0].issues).toContain('duplicate_billing');
  await apply(excess, 'resolve', fixture.finance, 409);
  const wrong = await call<Invoice>(fixture.finance, openPath, 201, 'POST', draft('INV-PRICE', '2', '11'));
  expect((await apply(wrong, 'match')).status).toBe('DISPUTED');
  expect((await details(wrong)).matchReport.rows[0].issues).toContain('price');
  await call(fixture.finance, invoiceUrl(wrong) + '/payments', 409, 'POST', paymentInput('1'));
  await call(fixture.finance, base + '/policies', 403, 'POST', { currency: 'USD', priceTolerance: '1', taxTolerance: '1' });
  await call(fixture.owner, base + '/policies', 200, 'POST', { currency: 'USD', priceTolerance: '0.1', taxTolerance: '1' });
  approved = await apply(first, 'approve');
  expect(approved).toMatchObject({ status: 'APPROVED', total: '60', outstanding: '60' });
  expect(await budget()).toMatchObject({ committed: '40', spent: '60', available: '900' });
  await call(fixture.employee, '/organizations/' + fixture.other.id + '/payables/invoices/' + approved.id, 404);
});

test('handles simulator failure, retries, concurrent authorizations, reconciliation and signed replay', async () => {
  const path = invoiceUrl(approved) + '/payments';
  await call(fixture.owner, path, 403, 'POST', paymentInput('1'));
  const requested = await call<Payment>(fixture.finance, path, 201, 'POST', paymentInput('20', true));
  const failed = await waitPayment(requested.id, 'FAILED');
  expect(await details(approved)).toMatchObject({ paid: '0', outstanding: '60' });
  const attemptId = failed.attempts[0].id;
  await call(fixture.finance, base + '/payments/' + requested.id + '/retry', 200, 'POST', { attemptId, reason: 'Retry failed simulated settlement.' });
  const partial = await waitPayment(requested.id, 'SUCCESSFUL');
  expect(partial.attempts.map(item => item.status)).toEqual(['SUCCESSFUL', 'FAILED']);
  expect(await details(approved)).toMatchObject({ status: 'PARTIALLY_PAID', paid: '20', outstanding: '40' });

  const same = paymentInput('40');
  const [one, two, competing] = await Promise.all([
    endpoint<Payment>(path, fixture.finance.cookie, 'POST', same),
    endpoint<Payment>(path, fixture.finance.cookie, 'POST', same),
    endpoint<Payment>(path, fixture.finance.cookie, 'POST', paymentInput('40'))
  ]);
  const entries = [one, two, competing];
  const accepted = entries.filter(entry => entry.status === 201);
  expect(accepted.length).toBeGreaterThan(0);
  expect(new Set(accepted.map(entry => entry.body.id)).size).toBe(1);
  expect(entries.filter(entry => entry.status === 409).length).toBeGreaterThan(0);
  const paid = await waitPayment(accepted[0].body.id, 'SUCCESSFUL');
  expect(await details(approved)).toMatchObject({ status: 'PAID', paid: '60', outstanding: '0' });
  await call(fixture.finance, path, 409, 'POST', paymentInput('1'));

  const event = paid.attempts[0];
  const webhook = '/payables/webhooks/simulator';
  await endpoint(webhook, '', 'POST', {}).then(result => expect(result.status).toBe(401));
  const secret = process.env.SIMULATOR_WEBHOOK_SECRET;
  expect(secret?.length ?? 0).toBeGreaterThanOrEqual(32);
  const body = JSON.stringify({ organizationId: fixture.organization.id, reference: event.reference,
    eventId: event.simulator.eventId, status: event.simulator.status });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', secret!).update(timestamp + '.').update(body).digest('hex');
  const server = process.env.TEST_API ?? 'http://localhost:4000';
  const replay = await fetch(server + '/api' + webhook, { method: 'POST', body, headers: {
    'Content-Type': 'application/json', 'X-OpsFlow-Timestamp': timestamp, 'X-OpsFlow-Signature': signature
  } });
  expect(replay.status).toBe(200);
  expect(await replay.json()).toMatchObject({ repeated: true });
  const reconciled = await call<Payment>(fixture.finance, base + '/payments/' + paid.id + '/reconcile', 200, 'POST');
  expect(reconciled.reconciledAt).toBeTruthy();
  expect(await budget()).toMatchObject({ committed: '40', spent: '60' });
  const current = await call<Order>(fixture.owner, fixture.base + '/orders/' + order.id);
  await call(fixture.owner, fixture.base + '/orders/' + order.id + '/transition', 200, 'POST', { action: 'close', revision: current.revision, reason: 'Only accepted stock is payable.' });
  expect(await budget()).toMatchObject({ committed: '20', spent: '60', available: '920' });
});

test('requires explicit service acceptance and reverses an unpaid posting through the ledger', async () => {
  const serviceOrder = await issueOrder(fixture, await createOrder(fixture, await submitPurchase(fixture, await draftPurchase(fixture, '1', '10', true))));
  const service = await call<Invoice>(fixture.finance, base + '/invoices', 201, 'POST', draft('INV-SERVICE', '1', '15', serviceOrder, 1));
  expect((await apply(service, 'match')).status).toBe('DISPUTED');
  expect((await details(service)).matchReport.rows[0].issues).toContain('missing_evidence');
  const accept = base + '/orders/' + serviceOrder.id + '/service-acceptances';
  const evidence = { position: 1, quantity: '1', reference: 'Service sign-off', acceptedOn: today(), reason: 'Facilities verified completed assembly.' };
  await call(fixture.finance, accept, 403, 'POST', evidence);
  await call(fixture.owner, accept, 201, 'POST', evidence);
  await call(fixture.owner, accept, 409, 'POST', { ...evidence, reference: 'Duplicate work' });
  expect((await apply(service, 'match')).status).toBe('MATCHED');
  const fiscal = await budget();
  const authorized = await apply(service, 'approve');
  expect(authorized.status).toBe('APPROVED');
  expect((await budget()).spent).toBe('75');
  expect((await apply(authorized, 'reverse')).status).toBe('REVERSED');
  expect((await details(service)).postings.map(post => post.expenditureDelta)).toEqual(['15', '-15']);
  expect(await budget()).toEqual(fiscal);
  await call(fixture.finance, invoiceUrl(service) + '/payments', 409, 'POST', paymentInput('1'));
});

test('keeps PDF objects private and available only through tenant-authorized invoice downloads', async () => {
  const invoice = await call<Invoice>(fixture.finance, base + '/invoices', 201, 'POST', draft('INV-PDF', '1'));
  const path = invoiceUrl(invoice) + '/attachments';
  const server = process.env.TEST_API ?? 'http://localhost:4000';
  const multipart = (bytes: string) => {
    const form = new FormData();
    form.set('file', new Blob([bytes], { type: 'application/pdf' }), 'synthetic-invoice.pdf');
    return form;
  };
  const options = { method: 'POST', headers: { Origin: origin, 'X-OpsFlow-Request': '1', Cookie: fixture.finance.cookie } };
  expect((await fetch(server + '/api' + path, { ...options, body: multipart('not a PDF') })).status).toBe(400);
  const bytes = '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n';
  const upload = await fetch(server + '/api' + path, { ...options, body: multipart(bytes) });
  expect(upload.status).toBe(201);
  const { id } = await upload.json() as { id: string };
  const download = await fetch(server + '/api' + path + '/' + id, { headers: { Cookie: fixture.finance.cookie } });
  expect(download.status).toBe(200);
  expect(download.headers.get('content-disposition')).toContain('attachment');
  expect(await download.text()).toBe(bytes);
  const cross = '/api/organizations/' + fixture.other.id + '/payables/invoices/' + invoice.id + '/attachments/' + id;
  expect((await fetch(server + cross, { headers: { Cookie: fixture.employee.cookie } })).status).toBe(404);
});

test('simultaneous matching cannot claim the same accepted quantities twice', async () => {
  const next = await createOrder(fixture, await submitPurchase(fixture, await draftPurchase(fixture, '3', '10')));
  await call(fixture.finance, base + '/invoices', 404, 'POST', draft('INV-BEFORE-ISSUE', '1', '10', next));
  await issueOrder(fixture, next);
  await call(fixture.finance, fixture.base + '/orders/' + next.id + '/receipts', 201, 'POST', receiptInput(fixture, 'Concurrency receipt', '3'));
  const invoices = await Promise.all(['INV-RACE-A', 'INV-RACE-B'].map(number =>
    call<Invoice>(fixture.finance, base + '/invoices', 201, 'POST', draft(number, '2', '10', next))));
  const matched = await Promise.all(invoices.map(invoice =>
    call<Invoice>(fixture.finance, invoiceUrl(invoice) + '/action', 200, 'POST', { action: 'match', revision: invoice.revision, reason: '' })));
  expect(matched.map(invoice => invoice.status).sort()).toEqual(['DISPUTED', 'MATCHED']);
});
