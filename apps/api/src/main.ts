import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { startTelemetry } from './observability/tracing';
import { config } from './config';

async function main() {
  const telemetry = startTelemetry();
  const { AppModule, configure } = await import('./app');
  const { RealtimeNotifications } = await import('./observability/realtime');
  const app = await NestFactory.create(AppModule, { logger: new ConsoleLogger({ json: true }), bodyParser: false });
  configure(app);
  await app.init();
  await app.get(RealtimeNotifications).attach(app.getHttpServer());
  process.once('beforeExit', () => { void telemetry.shutdown(); });
  await app.listen(config.API_PORT, '0.0.0.0');
}
void main();
