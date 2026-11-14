import { Injectable } from '@nestjs/common';
import type { PrismaService, Tx } from '../../../../platform/prisma/prisma.service.js';

type Db = Tx | PrismaService;

export type ProductRef = { id: string; code: string; name: string; baseUom: string; uoms: string[]; isActive: boolean };
/** What the stock engine needs: unit factors to base (INV-R02) and batch tracking (ADR-013). */
export type StockProductRef = ProductRef & { trackBatch: boolean; factors: Map<string, string> };

const STOCK_SELECT = {
  id: true,
  code: true,
  name: true,
  baseUom: true,
  isActive: true,
  trackBatch: true,
  uoms: { select: { uomCode: true, factorToBase: true } },
} as const;
const toStockRef = (r: {
  id: string;
  code: string;
  name: string;
  baseUom: string;
  isActive: boolean;
  trackBatch: boolean;
  uoms: { uomCode: string; factorToBase: { toString(): string } }[];
}): StockProductRef => ({
  id: r.id,
  code: r.code,
  name: r.name,
  baseUom: r.baseUom,
  isActive: r.isActive,
  trackBatch: r.trackBatch,
  uoms: r.uoms.map((u) => u.uomCode),
  factors: new Map(r.uoms.map((u) => [u.uomCode, u.factorToBase.toString()])),
});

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

  /** Products with unit factors & batch tracking, by id (stock engine) or by code (imports). */
  async stockInfo(db: Db, companyId: string, ids: string[]): Promise<Map<string, StockProductRef>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await db.product.findMany({ where: { companyId, id: { in: unique } }, select: STOCK_SELECT });
    return new Map(rows.map((r) => [r.id, toStockRef(r)]));
  }

  async stockInfoByCodes(db: Db, companyId: string, codes: string[]): Promise<Map<string, StockProductRef>> {
    const unique = [...new Set(codes.map((c) => c.toUpperCase()))];
    if (unique.length === 0) return new Map();
    const rows = await db.product.findMany({ where: { companyId, code: { in: unique } }, select: STOCK_SELECT });
    return new Map(rows.map((r) => [r.code, toStockRef(r)]));
  }

  /** Sales lines (M5): unit factors + category, for prices & promotions. */
  async saleInfo(db: Db, companyId: string, ids: string[]): Promise<Map<string, StockProductRef & { categoryId: string | null }>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await db.product.findMany({ where: { companyId, id: { in: unique } }, select: { ...STOCK_SELECT, categoryId: true } });
    return new Map(rows.map((r) => [r.id, { ...toStockRef(r), categoryId: r.categoryId }]));
  }

  /** M6: weight per base unit (kg) for load vs vehicle capacity; 0 when not recorded. */
  async weights(db: Db, companyId: string, ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await db.product.findMany({ where: { companyId, id: { in: unique } }, select: { id: true, weightKg: true } });
    return new Map(rows.map((r) => [r.id, r.weightKg.toString()]));
  }

  /** Category names by id. */
  async categories(db: Db, companyId: string, ids: string[]): Promise<Map<string, { id: string; code: string; name: string }>> {
    const unique = [...new Set(ids)].filter(Boolean);
    if (unique.length === 0) return new Map();
    const rows = await db.category.findMany({ where: { companyId, id: { in: unique } }, select: { id: true, code: true, name: true } });
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** M7: what a cashier register caches for scanning — active products with units & barcodes. */
  async catalog(db: Db, companyId: string): Promise<{ id: string; code: string; name: string; categoryId: string | null; baseUom: string; soldByWeight: boolean; uoms: { code: string; factor: string }[]; barcodes: { code: string; uom: string }[] }[]> {
    const rows = await db.product.findMany({
      where: { companyId, isActive: true },
      select: { id: true, code: true, name: true, categoryId: true, baseUom: true, soldByWeight: true, uoms: { select: { uomCode: true, factorToBase: true } }, barcodes: { select: { code: true, uomCode: true } } },
      orderBy: { code: 'asc' },
    });
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      categoryId: r.categoryId,
      baseUom: r.baseUom,
      soldByWeight: r.soldByWeight || r.baseUom === 'KG',
      uoms: [{ code: r.baseUom, factor: '1' }, ...r.uoms.filter((u) => u.uomCode !== r.baseUom).map((u) => ({ code: u.uomCode, factor: u.factorToBase.toString() }))],
      barcodes: r.barcodes.map((b) => ({ code: b.code, uom: b.uomCode })),
    }));
  }

  /** Resolve a scanned barcode (or a product code) to the product and the unit it stands for. */
  async byBarcode(db: Db, companyId: string, code: string): Promise<{ productId: string; uomCode: string } | null> {
    const value = code.trim();
    const bc = await db.barcode.findFirst({ where: { companyId, code: value }, select: { productId: true, uomCode: true } });
    if (bc) return bc;
    const p = await db.product.findFirst({ where: { companyId, code: value.toUpperCase() }, select: { id: true, baseUom: true } });
    return p ? { productId: p.id, uomCode: p.baseUom } : null;
  }

  /**
   * (id, code) of the company's products ordered by code, optionally filtered by code/name — lets
   * other modules sort and search their own rows by product without joining core tables (ADR-001).
   */
  async index(db: Db, companyId: string, q?: string): Promise<{ id: string; code: string }[]> {
    return db.product.findMany({
      where: { companyId, ...(q ? { OR: [{ code: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }] } : {}) },
      select: { id: true, code: true },
      orderBy: { code: 'asc' },
    });
  }
}
