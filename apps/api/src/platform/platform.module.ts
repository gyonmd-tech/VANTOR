import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { AppConfig } from '../config.js';
import { PrismaService } from './prisma/prisma.service.js';
import { ProblemDetailsFilter } from './http/problem-details.filter.js';
import { createValidationPipe } from './http/validation.js';
import { SessionService } from './auth/session.service.js';
import { AuthGuard } from './auth/auth.guard.js';
import { AuditService } from './audit/audit.service.js';
import { OutboxService } from './outbox/outbox.service.js';
import { EventLogHandler } from './outbox/event-log.handler.js';
import { PermissionSyncService } from './permissions/permission-sync.service.js';
import { DataHubRegistry } from './datahub/importer.js';
import { AssistantToolRegistry } from './assistant/tool-registry.js';

/**
 * Shared kernel: cross-cutting services every module may use (DB, auth, audit, outbox, errors).
 * Business modules never import each other except through `public/` (ADR-001).
 */
@Global()
@Module({
  providers: [
    { provide: AppConfig, useFactory: () => new AppConfig() },
    PrismaService,
    SessionService,
    AuditService,
    OutboxService,
    EventLogHandler,
    PermissionSyncService,
    DataHubRegistry,
    AssistantToolRegistry,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    { provide: APP_PIPE, useFactory: createValidationPipe },
  ],
  exports: [AppConfig, PrismaService, SessionService, AuditService, OutboxService, DataHubRegistry, AssistantToolRegistry],
})
export class PlatformModule {}
