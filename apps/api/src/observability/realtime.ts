import { Injectable, Logger, Module, type OnModuleDestroy } from '@nestjs/common';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import type Redis from 'ioredis';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import { AuthModule, AuthService, sessionCookie } from '../auth';
import { config } from '../config';
import { Database, Infrastructure } from '../infrastructure';

const bus = 'opsflow:notification-invalidation';
const update = z.strictObject({ organizationId: z.uuid(), recipients: z.array(z.uuid()).min(1).max(100) });
const room = (organizationId: string, userId: string) => organizationId + '/' + userId;
const originAllowed = ({ headers }: IncomingMessage) => headers.origin === config.APP_ORIGIN ||
  (!headers.origin && headers['sec-fetch-site'] === 'same-origin');
const credential = (socket: Socket) => socket.request.headers.cookie?.split(';')
  .map(value => value.trim()).find(value => value.startsWith(sessionCookie + '='))?.slice(sessionCookie.length + 1);

@Injectable()
export class RealtimeNotifications implements OnModuleDestroy {
  private readonly log = new Logger(RealtimeNotifications.name);
  private io?: Server;
  private subscriber?: Redis;

  constructor(private readonly auth: AuthService, private readonly db: Database, private readonly infra: Infrastructure) {}

  async attach(server: HttpServer) {
    const io = new Server(server, {
      path: '/api/realtime', addTrailingSlash: false, serveClient: false, maxHttpBufferSize: 4096,
      cors: { origin: config.APP_ORIGIN, credentials: true },
      allowRequest: (req, done) => done(null, originAllowed(req))
    });
    this.io = io;
    io.use(async (socket, next) => {
      try {
        const organizationId = z.uuid().parse(socket.handshake.auth.organizationId);
        const user = await this.authorize(socket, organizationId);
        await socket.join(room(organizationId, user));
        next();
      } catch {
        next(new Error('Workspace connection unavailable.'));
      }
    });
    this.subscriber = this.infra.redis.duplicate();
    this.subscriber.on('error', () => this.log.warn({ event: 'realtime.subscription_error' }));
    this.subscriber.on('message', (_channel, body) => {
      void this.invalidate(body).catch(() => this.log.warn({ event: 'realtime.invalidation_failed' }));
    });
    try { await this.subscriber.subscribe(bus); }
    catch { this.log.warn({ event: 'realtime.subscription_unavailable' }); }
  }

  private async authorize(socket: Socket, organizationId: string, expected?: string) {
    const session = await this.auth.identifyCredential(credential(socket));
    if (expected && expected !== session.userId) throw new Error('Recipient changed.');
    await this.db.membership.findUniqueOrThrow({ where: { organizationId_userId: { organizationId, userId: session.userId } },
      select: { userId: true } });
    return session.userId;
  }

  private async invalidate(body: string) {
    const message = update.safeParse(JSON.parse(body));
    if (!this.io || !message.success) return;
    const { organizationId, recipients } = message.data;
    for (const userId of recipients) {
      const ids = this.io.sockets.adapter.rooms.get(room(organizationId, userId));
      if (!ids) continue;
      for (const id of ids) {
        const socket = this.io.sockets.sockets.get(id);
        if (!socket) continue;
        try {
          await this.authorize(socket, organizationId, userId);
          socket.emit('notifications:changed');
        } catch {
          socket.disconnect(true);
        }
      }
    }
  }

  async notify(organizationId: string, recipients: string[]) {
    try {
      for (let offset = 0; offset < recipients.length; offset += 100) {
        await this.infra.redis.publish(bus, JSON.stringify({ organizationId, recipients: recipients.slice(offset, offset + 100) }));
      }
    } catch { this.log.warn({ event: 'realtime.publish_failed' }); }
  }

  onModuleDestroy() {
    this.subscriber?.disconnect();
    this.io?.disconnectSockets(true);
    this.io?.engine.close();
  }
}

@Module({ imports: [AuthModule], providers: [RealtimeNotifications], exports: [RealtimeNotifications] })
export class RealtimeModule {}
