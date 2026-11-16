import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { AppConfig } from './config.js';
import { installSimClock, simClockMiddleware } from './platform/clock/sim-clock.js';

export function configureApp(app: NestExpressApplication): void {
  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  // ADR-030: a per-request business clock (the simulator's date, only when enabled).
  installSimClock();
  app.use(simClockMiddleware(app.get(AppConfig).simulationEnabled));
  // Profile photos & banners arrive as resized data URLs (≤ ~1 MB).
  app.useBodyParser('json', { limit: '2mb' });
  app.set('trust proxy', 'loopback');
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
