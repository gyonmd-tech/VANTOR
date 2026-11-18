import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { uuidv7 } from '@vantor/domain-kit';
import { HR_ROLE_DEFS, P } from '@vantor/contracts';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { HR_PERMISSIONS } from './permissions.js';

/** Built-in HR roles exist in every installation; existing roles are never changed (ADR-040 §5). */
@Injectable()
export class HrRoleSyncService implements OnApplicationBootstrap {
  private readonly logger = new Logger('HrRoleSync');
  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap(): Promise<void> {
    let created = 0;
    await this.prisma.tx(
      async (tx) => {
        // The keys must exist before roles point at them (permission sync may run after this).
        for (const p of HR_PERMISSIONS) await tx.permission.upsert({ where: { key: p.key }, create: { key: p.key, description: p.description }, update: {} });
        await tx.permission.upsert({ where: { key: P.assistant.use }, create: { key: P.assistant.use, description: 'Bertanya ke Asisten AI' }, update: {} });
        for (const r of HR_ROLE_DEFS) {
          if (await tx.role.findUnique({ where: { code: r.code } })) continue;
          const id = uuidv7();
          await tx.role.create({ data: { id, code: r.code, name: r.name, description: r.description } });
          await tx.rolePermission.createMany({ data: r.permissions.map((k) => ({ roleId: id, permissionKey: k })), skipDuplicates: true });
          created += 1;
        }
      },
      { timeoutMs: 30_000 },
    );
    if (created) this.logger.log(`${created} HR roles created`);
  }
}
