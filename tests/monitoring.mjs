import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';

const grafana = 'http://localhost:3001';
const password = process.env.GRAFANA_ADMIN_PASSWORD;
assert.ok(password, 'Load the local Grafana administrator password from the environment.');
const headers = { Authorization: 'Basic ' + Buffer.from('opsflow:' + password).toString('base64') };
const signal = () => AbortSignal.timeout(6000);
const publicApi = process.env.TEST_API ?? 'http://localhost:4000';
const provisioned = '/api/dashboards/uid/opsflow-operations';

assert.equal((await fetch(grafana + provisioned, { signal: signal() })).status, 401);
const response = await fetch(grafana + provisioned, { headers, signal: signal() });
assert.equal(response.status, 200);
const { dashboard } = await response.json();
assert.equal(dashboard.uid, 'opsflow-operations');
assert.equal(dashboard.panels.length, 8);
assert.equal((await fetch(publicApi + '/api/metrics', { signal: signal() })).status, 404);
const health = await fetch(publicApi + '/api/health', { signal: signal() });
assert.deepEqual(await health.json(), { status: 'ok', database: 'up', redis: 'up' });

async function query(expression) {
  const path = '/api/datasources/proxy/uid/opsflow-prometheus/api/v1/query?query=' + encodeURIComponent(expression);
  const result = await fetch(grafana + path, { headers, signal: signal() });
  assert.equal(result.status, 200);
  const body = await result.json();
  assert.equal(body.status, 'success');
  assert.ok(body.data.result.length, 'Missing Prometheus samples for ' + expression);
  return body.data.result.map(row => ({ labels: row.metric, value: Number(row.value[1]) }));
}

assert.ok((await query('up{job="opsflow-api"}')).some(row => row.value === 1));
assert.ok((await query('sum(opsflow_http_request_duration_seconds_count)')).some(row => row.value > 0));
assert.equal((await query('opsflow_dependency_up')).filter(row => row.value === 1).length, 2);
const queues = await query('opsflow_queue_jobs');
assert.deepEqual([...new Set(queues.map(row => row.labels.queue))].sort(), ['opsflow-mail','opsflow-payout-simulator','opsflow-procurement']);
const spans = await query('opsflow_otel_spans_total');
for (const kind of ['database','http','job']) assert.ok(spans.some(row => row.labels.kind === kind && row.value > 0));
const outcomes = await query('opsflow_payment_processing_total');
for (const outcome of ['successful','failed']) assert.ok(outcomes.some(row => row.labels.outcome === outcome && row.value > 0));
console.log('Grafana dashboard, authenticated data source and live Prometheus request, readiness, queue, trace and simulator metrics verified.');
