import { Body, Controller, Get, Injectable, Module, Put } from '@nestjs/common';
import { DomainError } from '@vantor/domain-kit';
import {
  applyModuleChange,
  MODULE_IDS,
  P,
  setModulesSchema,
  type CompanyModulesDto,
  type ModuleChangeDto,
  type ModuleId,
  type SetModulesInput,
} from '@vantor/contracts';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { SessionService } from '../../../platform/auth/session.service.js';
import { CurrentActor, RequirePermission, type Actor } from '../../../platform/auth/actor.js';
import type { PermissionDef } from '../../../platform/permissions/permission-registry.js';

export const COMPANY_MODULE_PERMISSIONS: PermissionDef[] = [
  { key: P.module.manage, description: 'Menyalakan dan mematikan modul perusahaan (Administrasi › Modul)' },
];

const ENTITY = 'core.company_module';

/**
 * Administrasi › Modul (ADR-037 §2–4): which modules a company uses. A module switched off loses
 * its permissions for everyone at the next request (SessionService); its data stays. Small module,
 * so domain/application/http live in one file.
 */
@Injectable()
export class CompanyModulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
  ) {}

  async get(companyId: string): Promise<CompanyModulesDto> {
    const [rows, logs] = await Promise.all([
      this.prisma.companyModule.findMany({ where: { companyId } }),
      this.prisma.auditLog.findMany({ where: { companyId, entity: ENTITY }, orderBy: { at: 'desc' }, take: 40 }),
    ]);
    const actorIds = [...new Set(logs.map((l) => l.actorId).filter((x): x is string => !!x)), ...rows.map((r) => r.changedBy).filter((x): x is string => !!x)];
    const users = actorIds.length ? await this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, fullName: true } }) : [];
    const name = (id: string | null) => (id ? (users.find((u) => u.id === id)?.fullName ?? null) : null);
    const by = new Map(rows.map((r) => [r.module, r]));
    const history: ModuleChangeDto[] = logs.flatMap((l) => {
      const a = l.after as { module?: ModuleId; enabled?: boolean } | null;
      return a?.module && typeof a.enabled === 'boolean' ? [{ module: a.module, enabled: a.enabled, at: l.at.toISOString(), by: name(l.actorId) }] : [];
    });
    return {
      modules: MODULE_IDS.map((id) => {
        const r = by.get(id);
        return { id, enabled: r?.enabled ?? true, changedAt: r?.changedAt.toISOString() ?? null, changedBy: name(r?.changedBy ?? null) };
      }),
      history,
    };
  }

  async set(actor: Actor, input: SetModulesInput): Promise<CompanyModulesDto> {
    const body = setModulesSchema.parse(input);
    await this.prisma.tx(async (tx) => {
      const rows = await tx.companyModule.findMany({ where: { companyId: actor.companyId } });
      const off = rows.filter((r) => !r.enabled).map((r) => r.module as ModuleId);
      const result = applyModuleChange(off, body.on, body.off);
      if ('error' in result) throw new DomainError('CORE_MODULE_CONFLICT', result.error);
      const now = new Date();
      for (const id of MODULE_IDS) {
        const was = !off.includes(id);
        const is = !result.off.includes(id);
        if (was === is) continue;
        await tx.companyModule.upsert({
          where: { companyId_module: { companyId: actor.companyId, module: id } },
          create: { companyId: actor.companyId, module: id, enabled: is, changedAt: now, changedBy: actor.userId },
          update: { enabled: is, changedAt: now, changedBy: actor.userId },
        });
        await this.audit.record(tx, actor, { action: 'UPDATE', entity: ENTITY, entityId: id, before: { module: id, enabled: was }, after: { module: id, enabled: is } });
      }
    });
    this.sessions.invalidateModules(actor.companyId);
    return this.get(actor.companyId);
  }
}

@Controller('company-modules')
class CompanyModulesController {
  constructor(private readonly modules: CompanyModulesService) {}

  @Get()
  @RequirePermission(P.system.view)
  get(@CurrentActor() a: Actor): Promise<CompanyModulesDto> {
    return this.modules.get(a.companyId);
  }

  @Put()
  @RequirePermission(P.module.manage)
  set(@CurrentActor() a: Actor, @Body({ schema: setModulesSchema }) body: SetModulesInput): Promise<CompanyModulesDto> {
    return this.modules.set(a, body);
  }
}

@Module({ controllers: [CompanyModulesController], providers: [CompanyModulesService] })
export class CompanyModulesModule {}
