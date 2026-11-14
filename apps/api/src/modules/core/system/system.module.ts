import { Controller, Delete, Get, HttpCode, Module, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  auditListQuerySchema,
  outboxListQuerySchema,
  P,
  type AuditListQuery,
  type OutboxListQuery,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../../platform/auth/actor.js';
import type { PermissionDef } from '../../../platform/permissions/permission-registry.js';
import { SystemService } from './system.service.js';

export const SYSTEM_PERMISSIONS: PermissionDef[] = [
  { key: P.system.view, description: 'Melihat analitik sistem, antrean event, dan sesi' },
  { key: P.system.manage, description: 'Mengulang event gagal dan mencabut sesi pengguna' },
  { key: P.sim.clock, description: 'Akun simulator: memakai tanggal simulasi (hanya dev/demo, SIMULATION_ENABLED)', admin: false },
];

@Controller()
class SystemController {
  constructor(private readonly system: SystemService) {}

  @Get('system/overview')
  @RequirePermission(P.system.view)
  overview(@CurrentActor() a: Actor) {
    return this.system.overview(a);
  }

  @Get('system/events')
  @RequirePermission(P.system.view)
  events(@CurrentActor() a: Actor, @Query({ schema: outboxListQuerySchema }) q: OutboxListQuery) {
    return this.system.events(a, q);
  }

  @Post('system/events/:id/retry')
  @HttpCode(204)
  @RequirePermission(P.system.manage)
  async retry(@CurrentActor() a: Actor, @Param('id', { schema: z.uuid() }) id: string) {
    await this.system.retryEvent(a, id);
  }

  @Get('system/sessions')
  @RequirePermission(P.system.view)
  sessions(@CurrentActor() a: Actor) {
    return this.system.listSessions(a);
  }

  @Delete('system/sessions/:id')
  @HttpCode(204)
  @RequirePermission(P.system.manage)
  async revoke(@CurrentActor() a: Actor, @Param('id', { schema: z.string().regex(/^[a-f0-9]{64}$/) }) id: string) {
    await this.system.revokeSession(a, id);
  }

  @Get('audit-logs')
  @RequirePermission(P.audit.view)
  audit(@CurrentActor() a: Actor, @Query({ schema: auditListQuerySchema }) q: AuditListQuery) {
    return this.system.auditLogs(a, q);
  }
}

@Module({ controllers: [SystemController], providers: [SystemService] })
export class SystemModule {}
