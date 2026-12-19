import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { AppConfig } from './config.js';
import { installSimClock, simClockMiddleware } from './platform/clock/sim-clock.js';
import { demoGuardMiddleware, demoNow } from './platform/demo/demo-mode.js';

export function configureApp(app: NestExpressApplication): void {
  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  const config = app.get(AppConfig);
  // ADR-030: a per-request business clock (the simulator's date, only when enabled). The public
  // demo pins "today" to the last simulated day so its data stays current.
  const demoToday = config.demoToday;
  installSimClock(demoToday ? () => demoNow(demoToday) : undefined);
  app.use(simClockMiddleware(config.simulationEnabled));
  if (config.demoMode) app.use(demoGuardMiddleware());
  // Profile photos & banners arrive as resized data URLs (≤ ~1 MB).
  app.useBodyParser('json', { limit: '2mb' });
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');
  app.enableShutdownHooks();
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  configureApp(app);
  const config = app.get(AppConfig);
  // The web app proxies /api to us (same origin), so CORS is only for direct tools in dev.
  app.enableCors({ origin: config.webOrigin, credentials: true });
  await app.listen(config.port);
}

if (process.env.VITEST === undefined) void bootstrap();
