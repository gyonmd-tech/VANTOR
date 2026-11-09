import { Injectable } from '@nestjs/common';
import type { PrismaService, Tx } from '../../../../platform/prisma/prisma.service.js';

type Db = Tx | PrismaService;

/** What other modules may ask the organization module (ADR-001: only through public/). */
@Injectable()
export class OrganizationFacade {
  /** Branch code for document numbers, or null if the branch does not belong to the company. */
  async branchCode(tx: Db, companyId: string, branchId: string): Promise<string | null> {
    const b = await tx.branch.findFirst({ where: { id: branchId, companyId }, select: { code: true } });
    return b?.code ?? null;
  }

  async branchSummary(tx: Db, companyId: string, branchIds: string[]) {
    if (branchIds.length === 0) return new Map<string, { id: string; code: string; name: string }>();
    const rows = await tx.branch.findMany({
      where: { companyId, id: { in: branchIds } },
      select: { id: true, code: true, name: true },
    });
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** True when every id is a branch of this company (used to validate user branch access). */
  async allBelong(tx: Db, companyId: string, branchIds: string[]): Promise<boolean> {
    if (branchIds.length === 0) return true;
    const n = await tx.branch.count({ where: { companyId, id: { in: branchIds } } });
    return n === new Set(branchIds).size;
  }

  /** Branch ids by code (upper-cased), for imports. */
  async branchIdsByCode(db: Db, companyId: string): Promise<Map<string, string>> {
    const rows = await db.branch.findMany({ where: { companyId }, select: { id: true, code: true } });
    return new Map(rows.map((r) => [r.code.toUpperCase(), r.id]));
  }
}
