import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { PlatformModule } from './platform/platform.module.js';
import { IdentityModule } from './modules/core/identity/identity.module.js';
import { ProductsModule } from './modules/core/products/products.module.js';
import { HealthController } from './health.controller.js';

const isDev = (process.env.NODE_ENV ?? 'development') === 'development';

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL ?? 'info',
        genReqId: (req, res) => {
          const id = (req.headers['x-request-id'] as string | undefined) ?? randomUUID();
          res.setHeader('x-request-id', id);
          return id;
        },
        redact: ['req.headers.cookie', 'req.headers["x-csrf-token"]', 'res.headers["set-cookie"]'],
        ...(isDev ? { transport: { target: 'pino-pretty', options: { singleLine: true } } } : {}),
      },
    }),
    PlatformModule,
    IdentityModule,
    ProductsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
