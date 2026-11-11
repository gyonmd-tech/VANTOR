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

  /** Usernames by id and ids by username (Data Hub columns that name a user, e.g. customer salesman). */
  async usernames(db: Db, companyId: string, ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)].filter(Boolean);
    if (unique.length === 0) return new Map();
    const rows = await db.user.findMany({ where: { companyId, id: { in: unique } }, select: { id: true, username: true } });
    return new Map(rows.map((u) => [u.id, u.username]));
  }

  async idsByUsername(db: Db, companyId: string, usernames: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(usernames.map((u) => u.toLowerCase()))].filter(Boolean);
    if (unique.length === 0) return new Map();
    const rows = await db.user.findMany({ where: { companyId, username: { in: unique } }, select: { id: true, username: true } });
    return new Map(rows.map((u) => [u.username, u.id]));
  }

  /** Active users holding a role (e.g. SALESMAN for customer assignment). */
  async withRole(db: Db, companyId: string, roleCode: string): Promise<{ id: string; username: string; fullName: string }[]> {
    return db.user.findMany({ where: { companyId, isActive: true, roles: { some: { role: { code: roleCode } } } }, select: { id: true, username: true, fullName: true }, orderBy: { fullName: 'asc' } });
  }
}
