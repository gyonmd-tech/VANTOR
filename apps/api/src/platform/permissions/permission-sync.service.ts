import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { ALL_PERMISSIONS } from '../../modules/permissions.js';

export const SUPER_ROLE = 'ADMIN';

/**
 * Permissions live in code; on startup they are upserted into core.permissions and granted to the
 * ADMIN role, so a new module's permissions exist without a manual migration (docs/foundation/08 §1).
 */
@Injectable()
export class PermissionSyncService implements OnApplicationBootstrap {
  private readonly logger = new Logger('PermissionSync');
  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.sync();
  }

  async sync(): Promise<void> {
    await this.prisma.tx(async (tx) => {
      for (const p of ALL_PERMISSIONS) {
        await tx.permission.upsert({
          where: { key: p.key },
          create: { key: p.key, description: p.description },
          update: { description: p.description },
        });
      }
      const admin = await tx.role.findUnique({ where: { code: SUPER_ROLE } });
      if (admin) {
        await tx.rolePermission.createMany({
          data: ALL_PERMISSIONS.filter((p) => p.admin !== false).map((p) => ({ roleId: admin.id, permissionKey: p.key })),
          skipDuplicates: true,
        });
      }
      // One upsert per permission (60+): on a busy machine this can pass the 5 s default and crash startup.
    }, { timeoutMs: 60_000 });
    this.logger.log(`${ALL_PERMISSIONS.length} permissions synced`);
  }
}
