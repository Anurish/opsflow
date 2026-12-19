import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { context, propagation, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { BatchSpanProcessor, NodeTracerProvider, type ReadableSpan, type SpanProcessor } from '@opentelemetry/sdk-trace-node';
import { PrismaInstrumentation, registerInstrumentations } from '@prisma/instrumentation';
import { jobs, spans } from './metrics';

export type JobContext = { correlationId?: string | null; traceparent?: string | null };
const correlation = new AsyncLocalStorage<string>();
const tracer = () => trace.getTracer('opsflow');
const safeId = (value?: string | null) => value && /^[0-9a-f-]{36}$/i.test(value) ? value : randomUUID();

export function correlationId() { return correlation.getStore(); }
export function jobContext() {
  const headers: Record<string, string> = {};
  propagation.inject(context.active(), headers);
  return { correlationId: correlationId(), traceparent: headers.traceparent };
}

export function startTelemetry() {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT;
  const counter: SpanProcessor = { onStart() {}, onEnd(span: ReadableSpan) {
    const kind = span.name.startsWith('prisma:') || span.name.startsWith('database.') ? 'database'
      : span.name.startsWith('job.') ? 'job' : 'http';
    spans.inc({ kind });
  }, async forceFlush() {}, async shutdown() {} };
  const processors: SpanProcessor[] = [counter];
  if (endpoint) {
    const batch = new BatchSpanProcessor(new OTLPTraceExporter({ url: endpoint }), { maxQueueSize: 512, maxExportBatchSize: 128 });
    processors.push({ onStart: (span, parent) => batch.onStart(span, parent), onEnd: span => {
      // Export the timing and operation family. Database attributes can include SQL.
      const prisma = span.name.startsWith('prisma:');
      const attributes = prisma ? {} : span.attributes;
      batch.onEnd({ ...span, spanContext: () => span.spanContext(), attributes, status: { code: span.status.code }, events: [] });
    }, forceFlush: () => batch.forceFlush(), shutdown: () => batch.shutdown() });
  }
  const provider = new NodeTracerProvider({ spanProcessors: processors });
  provider.register();
  registerInstrumentations({ tracerProvider: provider, instrumentations: [new PrismaInstrumentation({
    ignoreSpanTypes: [/serialize/, /deserialize/]
  })] });
  return provider;
}

export function httpContext(method: string, execute: (id: string, finish: (status: number, route: string) => void) => void) {
  const id = safeId();
  tracer().startActiveSpan('HTTP ' + method, { kind: SpanKind.SERVER, attributes: { 'http.request.method': method, 'opsflow.correlation_id': id } },
    span => correlation.run(id, () => execute(id, (status, route) => {
      span.setAttribute('http.route', route);
      span.setAttribute('http.response.status_code', status);
      if (status >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
      span.end();
    })));
}

export function databaseSpan<T>(operation: string, execute: () => Promise<T>) {
  return tracer().startActiveSpan('database.' + operation, { kind: SpanKind.CLIENT }, async span => {
    try { return await execute(); }
    catch (error) { span.setStatus({ code: SpanStatusCode.ERROR }); throw error; }
    finally { span.end(); }
  });
}

export function runJob<T>(queue: string, origin: JobContext, log: { warn: (value: object) => void }, execute: () => Promise<T>) {
  const id = safeId(origin.correlationId);
  const parent = origin.traceparent ? propagation.extract(ROOT_CONTEXT, { traceparent: origin.traceparent }) : ROOT_CONTEXT;
  return tracer().startActiveSpan('job.' + queue, { kind: SpanKind.CONSUMER, attributes: { 'messaging.destination.name': queue,
    'opsflow.correlation_id': id } }, parent, span => correlation.run(id, async () => {
    try {
      const result = await execute();
      jobs.inc({ queue, outcome: 'completed' });
      return result;
    } catch (error) {
      span.setStatus({ code: SpanStatusCode.ERROR });
      jobs.inc({ queue, outcome: 'failed' });
      log.warn({ event: 'background.job_failed', queue, correlationId: id, type: error instanceof Error ? error.name : 'Unknown' });
      throw error;
    } finally { span.end(); }
  }));
}
