import { BadRequestException, Injectable, Logger, type OnModuleDestroy, type OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { watchQueue } from '../observability/metrics';
import { runJob, type JobContext } from '../observability/tracing';
import { Queue, Worker } from 'bullmq';
import { Database, Infrastructure } from '../infrastructure';
import { parse } from '../procurement/input';
import { simulatedEvent } from './input';
import { Payments } from './payments';
import { signSimulator, verifySimulator } from './provider';

type Target = JobContext & { organizationId: string; id: string };
const queueName = 'opsflow-payout-simulator';

@Injectable()
export class PaymentWorker implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(PaymentWorker.name);
  private readonly queue: Queue<Target>;
  private readonly unwatch: () => boolean;
  private worker?: Worker<Target>;
  private timer?: ReturnType<typeof setInterval>;
  private sweep?: Promise<void>;

  constructor(private readonly db: Database, private readonly infra: Infrastructure, private readonly payments: Payments) {
    this.queue = new Queue<Target>(queueName, { connection: infra.redis });
    this.unwatch = watchQueue(this.queue);
  }

  onModuleInit() {
    this.queue.on('error', () => this.log.warn({ event: 'payout.queue_error' }));
    this.worker = new Worker<Target>(queueName, ({ data }) => runJob(queueName, data, this.log, async () => {
      const result = await this.payments.process(data.organizationId, data.id);
      if (!result) return;
      const payload = Buffer.from(JSON.stringify({ organizationId: data.organizationId, eventId: result.eventId,
        reference: result.reference, status: result.status }));
      const { timestamp, digest } = signSimulator(payload);
      await this.webhook(payload, timestamp, digest);
    }), { connection: { ...this.infra.redis.options, maxRetriesPerRequest: null }, concurrency: 2 });
    this.worker.on('error', () => this.log.warn({ event: 'payout.worker_error' }));
    this.worker.on('failed', () => this.log.warn({ event: 'payout.delivery_failed' }));
    this.timer = setInterval(() => {
      this.sweep ??= this.dispatch().catch(() => this.log.warn({ event: 'payout.dispatch_failed' })).finally(() => { this.sweep = undefined; });
    }, 1400);
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.sweep;
    await this.worker?.close();
    this.unwatch();
    await this.queue.close();
  }

  private async dispatch() {
    const attempts = await this.db.paymentAttempt.findMany({ where: { status: { in: ['PENDING', 'PROCESSING'] } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 100, select: { organizationId: true, id: true, correlationId: true, traceparent: true } });
    if (!attempts.length) return;
    await this.queue.addBulk(attempts.map(target => ({ name: 'settle', data: target, opts: {
      jobId: target.id, attempts: 5, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: true,
      removeOnFail: { age: 86400, count: 2000 }
    } })));
    for (const job of await this.queue.getJobs(['failed'], 0, 99, true)) {
      if (job.finishedOn && job.finishedOn < Date.now() - 60_000) await job.retry('failed', { resetAttemptsMade: true, resetAttemptsStarted: true });
    }
  }

  webhook(body?: Buffer, timestamp?: string, signature?: string) {
    if (!body || !timestamp || !signature) throw new UnauthorizedException('A simulator signature is required.');
    verifySimulator(body, timestamp, signature);
    let payload: unknown;
    try { payload = JSON.parse(body.toString('utf8')); }
    catch { throw new BadRequestException('Invalid simulator payload.'); }
    const event = parse(simulatedEvent, payload);
    return this.payments.receive(event.organizationId, event);
  }
}
