import { createServer, type Server } from 'node:http';
import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client';

export const registry = new Registry();
collectDefaultMetrics({ register: registry, prefix: 'opsflow_' });
export const requests = new Histogram({ name: 'opsflow_http_request_duration_seconds', help: 'API request latency in seconds',
  labelNames: ['method', 'route', 'status'] as const, registers: [registry], buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5] });
export const jobs = new Counter({ name: 'opsflow_background_jobs_total', help: 'Background job execution outcomes',
  labelNames: ['queue', 'outcome'] as const, registers: [registry] });
export const outcomes = new Counter({ name: 'opsflow_payment_processing_total', help: 'Simulated payout outcomes applied by the API',
  labelNames: ['outcome'] as const, registers: [registry] });
export const readiness = new Gauge({ name: 'opsflow_dependency_up', help: 'Most recent dependency readiness check',
  labelNames: ['service'] as const, registers: [registry] });
export const spans = new Counter({ name: 'opsflow_otel_spans_total', help: 'Completed OpenTelemetry spans by operation family',
  labelNames: ['kind'] as const, registers: [registry] });

type QueueMetrics = { name: string; getJobCounts(...types: ('waiting' | 'active' | 'delayed' | 'failed')[]): Promise<Record<string, number>> };
const queues = new Set<QueueMetrics>();
export function watchQueue(queue: QueueMetrics) {
  queues.add(queue);
  return () => queues.delete(queue);
}
const states = ['waiting', 'active', 'delayed', 'failed'] as const;
new Gauge({ name: 'opsflow_queue_jobs', help: 'BullMQ jobs by queue and state', labelNames: ['queue', 'state'] as const, registers: [registry],
  async collect() {
    this.reset();
    await Promise.all([...queues].map(async queue => {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        const counts = await Promise.race([queue.getJobCounts(...states), new Promise<null>(resolve => {
          timeout = setTimeout(() => resolve(null), 1000);
        })]);
        if (counts) for (const state of states) this.set({ queue: queue.name, state }, counts[state] ?? 0);
      } catch {
        // A disconnected queue has no sample for this scrape.
      } finally { clearTimeout(timeout); }
    }));
  }
});

@Injectable()
export class MetricsServer implements OnModuleInit, OnModuleDestroy {
  private server?: Server;
  async onModuleInit() {
    if (process.env.METRICS_ENABLED !== 'true') return;
    this.server = createServer((req, res) => {
      if (req.method !== 'GET' || req.url !== '/metrics') { res.writeHead(404).end(); return; }
      void registry.metrics().then(body => res.writeHead(200, { 'Content-Type': registry.contentType }).end(body),
        () => res.writeHead(503).end());
    });
    const server = this.server;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(9464, process.env.METRICS_HOST || '127.0.0.1', resolve);
    });
  }

  async onModuleDestroy() {
    const server = this.server;
    if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  }
}
