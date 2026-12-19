import { ConflictException, Global, Injectable, Logger, Module, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import nodemailer from 'nodemailer';
import { config } from './config';
import { watchQueue } from './observability/metrics';
import { databaseSpan, jobContext, runJob, type JobContext } from './observability/tracing';

function isWriteConflict(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return error.code === 'P2034';
  // The PostgreSQL adapter can surface a COMMIT conflict before Prisma translates it.
  if (!(error instanceof Error) || error.name !== 'DriverAdapterError') return false;
  const cause = error.cause;
  return typeof cause === 'object' && cause !== null && 'kind' in cause && cause.kind === 'TransactionWriteConflict';
}

@Injectable()
export class Database extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({ adapter: new PrismaPg({ connectionString: config.DATABASE_URL, connectionTimeoutMillis: 5000, max: 8 }) });
  }
  async onModuleInit() { await this.$connect(); }
  async onModuleDestroy() { await this.$disconnect(); }

  async transaction<T>(run: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await databaseSpan('transaction', () => this.$transaction(run, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
      } catch (error) {
        if (!isWriteConflict(error)) throw error;
        if (attempt === 3) throw new ConflictException('The data changed concurrently. Try again.');
        await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
      }
    }
  }
}

type EmailJob = JobContext & { email: string; subject: string; text: string };

@Injectable()
export class Infrastructure implements OnModuleInit, OnModuleDestroy {
  readonly redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 1, connectTimeout: 3000 });
  private readonly log = new Logger(Infrastructure.name);
  private readonly queue = new Queue<EmailJob>('opsflow-mail', { connection: this.redis });
  private readonly unwatch = watchQueue(this.queue);
  private readonly transport = nodemailer.createTransport({
    host: config.SMTP_HOST, port: config.SMTP_PORT, secure: config.SMTP_SECURE,
    auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } : undefined,
    requireTLS: Boolean(config.SMTP_USER) && !config.SMTP_SECURE,
    connectionTimeout: 5000, socketTimeout: 10000
  });
  private worker?: Worker<EmailJob>;

  onModuleInit() {
    this.redis.on('error', () => this.log.warn({ event: 'redis.connection_error' }));
    this.queue.on('error', () => this.log.warn({ event: 'mail.queue_error' }));
    this.worker = new Worker<EmailJob>('opsflow-mail', job => runJob('opsflow-mail', job.data, this.log, async () => {
      try {
        await this.transport.sendMail({ from: config.MAIL_FROM, to: job.data.email, subject: job.data.subject, text: job.data.text });
      } catch {
        throw new Error('SMTP delivery failed');
      }
    }), { connection: { url: config.REDIS_URL, maxRetriesPerRequest: null }, concurrency: 2 });
    this.worker.on('error', () => this.log.warn({ event: 'mail.worker_error' }));
    this.worker.on('failed', () => this.log.warn({ event: 'mail.delivery_failed' }));
  }

  async sendLink(email: string, subject: string, route: string, token: string) {
    try {
      await this.queue.add('send-link', { ...jobContext(), email, subject, text: subject + '\n\n' + config.APP_ORIGIN + route + '?token=' + encodeURIComponent(token) }, {
        attempts: 4, backoff: { type: 'exponential', delay: 1500 }, removeOnComplete: true, removeOnFail: true
      });
    } catch {
      throw new ServiceUnavailableException('Email delivery is temporarily unavailable. Try again shortly.');
    }
  }

  async throttle(key: string, limit: number, seconds: number) {
    const count = await this.redis.eval(
      "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]); end; return n",
      1, 'opsflow:limit:' + key, seconds
    );
    return Number(count) > limit;
  }

  async onModuleDestroy() {
    await this.worker?.close();
    this.unwatch();
    await this.queue.close();
    this.redis.disconnect();
    this.transport.close();
  }
}

@Global()
@Module({ providers: [Database, Infrastructure], exports: [Database, Infrastructure] })
export class InfrastructureModule {}
