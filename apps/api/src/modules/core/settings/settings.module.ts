import { Body, Controller, Get, Global, Injectable, Module, Param, Put } from '@nestjs/common';
import { DomainError } from '@vantor/domain-kit';
import {
  P,
  SETTING_KEYS,
  SETTINGS_SCHEMAS,
  saveSettingSchema,
  settingKeySchema,
  type SaveSettingInput,
  type SettingDto,
  type SettingKey,
  type SettingValue,
} from '@vantor/contracts';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { CurrentActor, RequirePermission, type Actor } from '../../../platform/auth/actor.js';
import type { PermissionDef } from '../../../platform/permissions/permission-registry.js';

export const SETTINGS_PERMISSIONS: PermissionDef[] = [
  { key: P.setting.view, description: 'Melihat pengaturan perusahaan' },
  { key: P.setting.manage, description: 'Mengubah pengaturan perusahaan dan pajak' },
];

/**
 * Typed settings (ADR-009): each key is validated by its Zod schema; unsaved keys return defaults.
 * Small module, so domain/application/http live in one file; it is also the public facade.
 */
@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get<K extends SettingKey>(companyId: string, key: K, db: Tx | PrismaService = this.prisma): Promise<SettingDto<K>> {
    const row = await db.setting.findUnique({ where: { companyId_key: { companyId, key } } });
    // Stored values are re-parsed so newly added fields get their defaults.
    const value = SETTINGS_SCHEMAS[key].parse(row?.value ?? {}) as SettingValue<K>;
    return { key, value, version: row?.version ?? 0, updatedAt: row?.updatedAt.toISOString() ?? null };
  }

  async all(companyId: string): Promise<SettingDto[]> {
    return Promise.all(SETTING_KEYS.map((k) => this.get(companyId, k)));
  }

  save(actor: Actor, key: SettingKey, input: SaveSettingInput): Promise<SettingDto> {
    return this.prisma.tx(async (tx) => {
      const parsed = SETTINGS_SCHEMAS[key].safeParse(input.value);
      if (!parsed.success) {
        throw new DomainError('CORE_SETTING_INVALID', parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
      }
      const current = await this.get(actor.companyId, key, tx);
      if (current.version !== input.version) {
        throw new DomainError('CORE_SETTING_VERSION_CONFLICT', 'Pengaturan sudah diubah orang lain. Muat ulang halaman.');
      }
      const value = parsed.data as Prisma.InputJsonValue;
      const row = await tx.setting.upsert({
        where: { companyId_key: { companyId: actor.companyId, key } },
        create: { companyId: actor.companyId, key, value, version: 1, updatedBy: actor.userId },
        update: { value, version: { increment: 1 }, updatedAt: new Date(), updatedBy: actor.userId },
      });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'core.setting', entityId: key, before: current.value, after: parsed.data });
      return { key, value: parsed.data, version: row.version, updatedAt: row.updatedAt.toISOString() } as SettingDto;
    });
  }
}

@Controller('settings')
class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  @RequirePermission(P.setting.view)
  all(@CurrentActor() a: Actor) {
    return this.settings.all(a.companyId);
  }

  @Get(':key')
  @RequirePermission(P.setting.view)
  get(@CurrentActor() a: Actor, @Param('key', { schema: settingKeySchema }) key: SettingKey) {
    return this.settings.get(a.companyId, key);
  }

  @Put(':key')
  @RequirePermission(P.setting.manage)
  save(
    @CurrentActor() a: Actor,
    @Param('key', { schema: settingKeySchema }) key: SettingKey,
    @Body({ schema: saveSettingSchema }) body: SaveSettingInput,
  ) {
    return this.settings.save(a, key, body);
  }
}

@Global()
@Module({ controllers: [SettingsController], providers: [SettingsService], exports: [SettingsService] })
export class SettingsModule {}
