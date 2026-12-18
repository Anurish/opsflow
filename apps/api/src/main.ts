import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule, configure } from './app';
import { config } from './config';

async function main() {
  const app = await NestFactory.create(AppModule, { logger: new ConsoleLogger({ json: true }), bodyParser: false });
  configure(app);
  await app.listen(config.API_PORT, '0.0.0.0');
}
void main();
