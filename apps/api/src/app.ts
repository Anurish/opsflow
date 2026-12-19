import 'reflect-metadata';
import { ArgumentsHost, Catch, Controller, ExceptionFilter, Get, HttpException, INestApplication, Logger, Module, ServiceUnavailableException, ValidationPipe } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiTags, DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { json, type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import { AuthModule, sessionCookie } from './auth';
import { config } from './config';
import { Database, Infrastructure, InfrastructureModule } from './infrastructure';
import { OrganizationsModule } from './organizations';
import { ProcurementModule } from './procurement/module';
import { PurchasingModule } from './purchasing/module';
import { PayablesModule } from './payables/module';

@ApiTags('Operations')
@Controller('health')
class HealthController {
  constructor(private readonly db: Database, private readonly infra: Infrastructure) {}
  @Get('live') live() { return { status: 'ok' }; }
  @Get() async ready() {
    try {
      await Promise.all([this.db.$queryRaw`SELECT 1`, this.infra.redis.ping()]);
      return { status: 'ok', database: 'up', redis: 'up' };
    } catch {
      throw new ServiceUnavailableException('A required service is unavailable.');
    }
  }
}

@Module({ imports: [InfrastructureModule, AuthModule, OrganizationsModule, ProcurementModule, PurchasingModule, PayablesModule], controllers: [HealthController] })
export class AppModule {}

@Catch()
class SafeErrors implements ExceptionFilter {
  private readonly log = new Logger(SafeErrors.name);
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : '';
    if (code === 'P2002' || code === 'P2003' || code === 'P2034') {
      res.status(409).json({ statusCode: 409, message: 'The change conflicts with existing records.' });
      return;
    }
    if (code === 'P2025') {
      res.status(404).json({ statusCode: 404, message: 'Record not found.' });
      return;
    }
    if (error instanceof HttpException) {
      const status = error.getStatus();
      const payload = error.getResponse();
      res.status(status).json(typeof payload === 'string' ? { statusCode: status, message: payload } : payload);
      return;
    }
    this.log.error({ event: 'request.failed', requestId: res.getHeader('x-request-id'), type: error instanceof Error ? error.name : 'Unknown', code });
    res.status(500).json({ statusCode: 500, message: 'An unexpected error occurred. Try again shortly.' });
  }
}

export function configure(app: INestApplication) {
  const infra = app.get(Infrastructure);
  const log = new Logger('HTTP');
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  app.enableCors({
    origin: config.APP_ORIGIN, credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'], allowedHeaders: ['Content-Type', 'X-OpsFlow-Request']
  });
  app.use(helmet({ contentSecurityPolicy: false, strictTransportSecurity: config.COOKIE_SECURE }));
  const simulatorPath = '/api/payables/webhooks/simulator';
  app.use(json({ limit: '32kb', verify: (request, _response, buffer) => {
    if ((request as Request).path === simulatorPath) (request as Request & { simulatorRawBody?: Buffer }).simulatorRawBody = buffer;
  } }));
  app.use(cookieParser());
  app.use(async (req: Request, res: Response, next: NextFunction) => {
    const started = Date.now();
    const requestId = randomUUID();
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('Cache-Control', 'no-store');
    if (!req.path.startsWith('/api/health')) {
      res.on('finish', () => log.log({ event: 'request.finished', requestId, method: req.method, status: res.statusCode, durationMs: Date.now() - started }));
    }
    const mutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (mutation && !(req.method === 'POST' && req.path === simulatorPath) && (req.get('Origin') !== config.APP_ORIGIN || req.get('X-OpsFlow-Request') !== '1')) {
      res.status(403).json({ message: 'This request did not originate from OpsFlow.' });
      return;
    }
    const credentialRoute = /^\/api\/auth\/(login|register|forgot|resend|reset|verify|google(?:\/callback)?)$/.test(req.path);
    if (credentialRoute) {
      try {
        if (await infra.throttle('auth:' + req.path + ':' + req.ip, 20, 60)) {
          res.setHeader('Retry-After', '60');
          res.status(429).json({ message: 'Too many attempts. Try again in a minute.' });
          return;
        }
      } catch {
        res.status(503).json({ message: 'Authentication is temporarily unavailable.' });
        return;
      }
    }
    next();
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, validationError: { target: false, value: false } }));
  app.useGlobalFilters(new SafeErrors());
  const options = new DocumentBuilder()
    .setTitle('OpsFlow API').setVersion('1.0').addCookieAuth(sessionCookie)
    .addSecurity('originProof', { type: 'apiKey', in: 'header', name: 'X-OpsFlow-Request', description: 'Send 1 with mutations from the configured origin.' }).build();
  SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, options));
  return app;
}
