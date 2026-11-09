import { Injectable } from '@nestjs/common';
import type { PrismaService, Tx } from '../../../../platform/prisma/prisma.service.js';

type Db = Tx | PrismaService;

/** What other modules may ask the users module: display names for "dibuat oleh" columns. */
@Injectable()
export class UsersFacade {
  async names(db: Db, companyId: string, ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)].filter(Boolean);
    if (unique.length === 0) return new Map();
    const rows = await db.user.findMany({ where: { companyId, id: { in: unique } }, select: { id: true, fullName: true } });
    return new Map(rows.map((u) => [u.id, u.fullName]));
  }
}
