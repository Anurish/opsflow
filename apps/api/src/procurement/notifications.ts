import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import type { z } from 'zod';
import { Database, Infrastructure } from '../infrastructure';
import { watchQueue } from '../observability/metrics';
import { runJob, type JobContext } from '../observability/tracing';
import { RealtimeNotifications } from '../observability/realtime';
import { canAccessPayables } from '../payables/access';
import { canViewStock } from '../purchasing/stock';
import { visibility } from './requisitions';
import { membership } from '../rbac';
import { stageAudience } from './approval';
import type { listInput } from './input';
import { key, paginate, result } from './records';

type EventKey = JobContext & { organizationId: string; eventId: string };
const queueName = 'opsflow-procurement';
const retryAfter = 60_000;

@Injectable()
export class ProcurementNotifications implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(ProcurementNotifications.name);
  private readonly queue: Queue<EventKey>;
  private readonly unwatch: () => boolean;
  private worker?: Worker<EventKey>;
  private timer?: ReturnType<typeof setInterval>;
  private sweep?: Promise<void>;

  constructor(private readonly db: Database, private readonly infra: Infrastructure, private readonly realtime: RealtimeNotifications) {
    this.queue = new Queue<EventKey>(queueName, { connection: infra.redis });
    this.unwatch = watchQueue(this.queue);
  }

  onModuleInit() {
    this.queue.on('error', () => this.log.warn({ event: 'procurement.queue_error' }));
    this.worker = new Worker<EventKey>(queueName, job => runJob(queueName, job.data, this.log, () => this.deliver(job.data)), {
      connection: { ...this.infra.redis.options, maxRetriesPerRequest: null }
    });
    this.worker.on('error', () => this.log.warn({ event: 'procurement.worker_error' }));
    this.worker.on('failed', () => this.log.warn({ event: 'procurement.delivery_failed' }));
    this.timer = setInterval(() => {
      this.sweep ??= this.dispatch().catch(() => {
        this.log.warn({ event: 'procurement.dispatch_failed' });
      }).finally(() => { this.sweep = undefined; });
    }, 1500);
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.sweep;
    await this.worker?.close();
    this.unwatch();
    await this.queue.close();
  }

  private async dispatch() {
    const events = await this.db.procurementOutbox.findMany({ where: { deliveredAt: null },
      orderBy: [{ createdAt: 'asc' }, { eventId: 'asc' }], take: 100, select: { organizationId: true, eventId: true, correlationId: true, traceparent: true } });
    if (!events.length) return;
    await this.queue.addBulk(events.map(event => ({ name: 'notify', data: event,
      opts: { jobId: event.eventId, attempts: 5, backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: { age: 3600, count: 2000 }, removeOnFail: { age: 86400, count: 2000 } }
    })));
    for (const job of await this.queue.getJobs(['failed'], 0, 99, true)) {
      if (job.finishedOn && job.finishedOn < Date.now() - retryAfter) {
        await job.retry('failed', { resetAttemptsMade: true, resetAttemptsStarted: true });
      }
    }
  }

  private async deliver({ organizationId, eventId }: EventKey) {
    const delivered = await this.db.transaction(async tx => {
      const where = { organizationId_eventId: { organizationId, eventId } };
      const event = await tx.procurementOutbox.findUniqueOrThrow({ where, select: { deliveredAt: true, stageId: true, requesterId: true, audience: true } });
      if (event.deliveredAt) return [];
      const recipients = new Set<string>();
      if (event.requesterId && await tx.membership.findUnique({
        where: { organizationId_userId: { organizationId, userId: event.requesterId } }, select: { userId: true }
      })) recipients.add(event.requesterId);
      if (event.audience.length) {
        const members = await tx.membership.findMany({ where: { organizationId, roles: { hasSome: event.audience },
          user: { verifiedAt: { not: null } } }, select: { userId: true } });
        for (const member of members) recipients.add(member.userId);
      }
      if (event.stageId) {
        const stage = await tx.approvalStage.findUnique({ where: key(organizationId, event.stageId), select: {
          scope: true, role: true, decision: true, run: { select: {
            resolvedAt: true, requisition: { select: { requesterId: true, departmentId: true } }
          } }
        } });
        if (stage && !stage.decision && !stage.run.resolvedAt) {
          const members = await tx.membership.findMany({
            where: stageAudience(organizationId, stage.run.requisition, stage), select: { userId: true }
          });
          for (const member of members) recipients.add(member.userId);
        }
      }
      await tx.procurementNotification.createMany({ data: [...recipients].map(userId => ({ organizationId, eventId, userId })), skipDuplicates: true });
      await tx.procurementOutbox.update({ where, data: { deliveredAt: new Date() }, select: { eventId: true } });
      return [...recipients];
    });
    await this.realtime.notify(organizationId, delivered);
  }

  async unread(organizationId: string, userId: string) {
    return this.db.transaction(async tx => {
      await membership(tx, organizationId, userId);
      return { unread: await tx.procurementNotification.count({ where: { organizationId, userId, readAt: null } }) };
    });
  }

  list(organizationId: string, userId: string, query: z.output<typeof listInput>) {
    return this.db.transaction(async tx => {
      const actor = await membership(tx, organizationId, userId);
      const where = { organizationId, userId };
      const [items, total, unread] = await Promise.all([
        tx.procurementNotification.findMany({ where, ...paginate(query), orderBy: [{ createdAt: 'desc' }, { eventId: 'asc' }],
          select: { eventId: true, createdAt: true, readAt: true, event: { select: {
            stageId: true, requesterId: true, audit: { select: { action: true, entityId: true, entity: true } }
          } } } }),
        tx.procurementNotification.count({ where }),
        tx.procurementNotification.count({ where: { ...where, readAt: null } })
      ]);
      const ids = (entity: string) => items.filter(item => item.event.audit.entity === entity).map(item => item.event.audit.entityId);
      const stock = canViewStock(actor.roles);
      const [requests, orders] = await Promise.all([
        tx.requisition.findMany({ where: { ...visibility(actor), organizationId, id: { in: ids('requisition') } }, select: { id: true } }),
        tx.purchaseOrder.findMany({ where: { organizationId, id: { in: ids('purchase_order') },
          approval: stock ? undefined : { requisition: { requesterId: userId } } }, select: { id: true } })
      ]);
      const links: Record<string, (id: string) => boolean> = {
        requisition: id => requests.some(row => row.id === id), purchase_order: id => orders.some(row => row.id === id),
        invoice: () => canAccessPayables(actor.roles), inventory_item: () => stock
      };
      return { ...result(items.map(item => ({ eventId: item.eventId, createdAt: item.createdAt, readAt: item.readAt,
        requisitionId: item.event.audit.entity === 'requisition' ? item.event.audit.entityId : null,
        ...(item.event.audit.entity === 'invoice' ? { invoiceId: item.event.audit.entityId } : {}),
        ...(item.event.audit.entity === 'purchase_order' ? { purchaseOrderId: item.event.audit.entityId } : {}),
        ...(item.event.audit.entity === 'inventory_item' ? { inventoryItemId: item.event.audit.entityId } : {}),
        linkAllowed: links[item.event.audit.entity]?.(item.event.audit.entityId) ?? false,
        action: item.event.requesterId !== userId && item.event.stageId ? 'approval_required' : item.event.audit.action
      })), total, query), unread };
    });
  }

  async read(organizationId: string, userId: string, eventId: string) {
    const marked = await this.db.transaction(async tx => {
      await membership(tx, organizationId, userId);
      const notification = await tx.procurementNotification.findUniqueOrThrow({
        where: { organizationId_eventId_userId: { organizationId, eventId, userId } }, select: { readAt: true }
      });
      if (!notification.readAt) await tx.procurementNotification.update({
        where: { organizationId_eventId_userId: { organizationId, eventId, userId } }, data: { readAt: new Date() }, select: { eventId: true }
      });
      return !notification.readAt;
    });
    if (marked) await this.realtime.notify(organizationId, [userId]);
    return { ok: true };
  }
}
