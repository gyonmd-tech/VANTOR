import { Injectable } from '@nestjs/common';
import type { PrismaService, Tx } from '../../../../platform/prisma/prisma.service.js';

type Db = Tx | PrismaService;

export type ProductRef = { id: string; code: string; name: string; baseUom: string; uoms: string[]; isActive: boolean };

/** Public API of the products module for other modules (pricing, inventory, sales, ...). */
@Injectable()
export class ProductsFacade {
  async byCodes(db: Db, companyId: string, codes: string[]): Promise<Map<string, ProductRef>> {
    const unique = [...new Set(codes.map((c) => c.toUpperCase()))];
    if (unique.length === 0) return new Map();
    const rows = await db.product.findMany({
      where: { companyId, code: { in: unique } },
      select: { id: true, code: true, name: true, baseUom: true, isActive: true, uoms: { select: { uomCode: true } } },
    });
    return new Map(rows.map((r) => [r.code, { ...r, uoms: r.uoms.map((u) => u.uomCode) }]));
  }

  async byIds(db: Db, companyId: string, ids: string[]): Promise<Map<string, ProductRef>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await db.product.findMany({
      where: { companyId, id: { in: unique } },
      select: { id: true, code: true, name: true, baseUom: true, isActive: true, uoms: { select: { uomCode: true } } },
    });
    return new Map(rows.map((r) => [r.id, { ...r, uoms: r.uoms.map((u) => u.uomCode) }]));
  }

  /** Product ids matching a free-text search on code or name (for price list filters). */
  async search(db: Db, companyId: string, q: string, take = 500): Promise<string[]> {
    const rows = await db.product.findMany({
      where: {
        companyId,
        OR: [{ code: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }],
      },
      select: { id: true },
      take,
    });
    return rows.map((r) => r.id);
  }
}
