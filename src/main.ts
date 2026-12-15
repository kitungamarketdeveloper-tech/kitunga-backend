import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ENV } from './config/config.module';
import type { Environment } from './config/environment';
import { AppLogger } from './common/app-logger';
import { configureApp } from './bootstrap';
async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const env = app.get<Environment>(ENV);
  app.useLogger(app.get(AppLogger));
  configureApp(app, env);
  app.enableShutdownHooks();
  await app.listen(env.port, '0.0.0.0');
}
void bootstrap().catch(() => { console.error('Kitunga API startup failed'); process.exit(1); });
