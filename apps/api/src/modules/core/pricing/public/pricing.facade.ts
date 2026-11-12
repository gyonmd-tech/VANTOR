import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import { Prisma } from '../../../../generated/prisma/client.js';
import type { PrismaService, Tx } from '../../../../platform/prisma/prisma.service.js';
import { ALL_BRANCHES, assertEditable, jakartaToday, resolvePrice, type PriceItem } from '../domain/price.js';
import type { Promo } from '../domain/promo.js';
import { toPromo } from '../application/promotions.service.js';
export { applyPromotions, type Promo, type PromoLine } from '../domain/promo.js';

type Db = Tx | PrismaService;

export type SetPriceInput = {
  companyId: string;
  priceListId: string;
  productId: string;
  uomCode: string;
  branchId: string | null;
  minQty: string;
  price: string;
  validFrom: string; // YYYY-MM-DD
  actorId: string | null;
};

export const toIsoDate = (d: Date) => d.toISOString().slice(0, 10);
const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

/**
 * Public API of the pricing module (ADR-012). Sales (M5) and POS (M7) call `resolve`; the products
 * module uses `retailPrices` for its list and `setPrice` for the optional initial retail price.
 */
@Injectable()
export class PricingFacade {
  async priceListId(db: Db, companyId: string, code: string): Promise<string> {
    const pl = await db.priceList.findUnique({ where: { companyId_code: { companyId, code } }, select: { id: true } });
    if (!pl) throw new DomainError('CORE_PRICE_LIST_NOT_FOUND', `Daftar harga ${code} tidak ditemukan.`);
    return pl.id;
  }

  /** Price lists of the company keyed by upper-case code (for partners & imports). */
  async listsByCode(db: Db, companyId: string): Promise<Map<string, { id: string; code: string; name: string }>> {
    const rows = await db.priceList.findMany({ where: { companyId }, select: { id: true, code: true, name: true } });
    return new Map(rows.map((r) => [r.code.toUpperCase(), r]));
  }

  /** CORE-R21 for one product/unit. */
  async resolve(
    db: Db,
    q: { companyId: string; priceListId: string; productId: string; uomCode: string; branchId: string | null; qty: string; date?: string },
  ) {
    const date = q.date ?? jakartaToday();
    const rows = await db.priceListItem.findMany({
      where: {
        priceListId: q.priceListId,
        productId: q.productId,
        uomCode: q.uomCode,
        validFrom: { lte: asDate(date) },
        branchId: { in: [ALL_BRANCHES, ...(q.branchId ? [q.branchId] : [])] },
        priceList: { companyId: q.companyId },
      },
    });
    return resolvePrice(rows.map(toItem), { branchId: q.branchId, qty: q.qty, date });
  }

  /** Active promotions for a price list on a date (ADR-021); used by sales (M5) and POS (M7). */
  async promotions(db: Db, q: { companyId: string; priceListId: string; date: string }): Promise<Promo[]> {
    const rows = await db.promotion.findMany({
      where: { companyId: q.companyId, isActive: true, validFrom: { lte: asDate(q.date) }, validTo: { gte: asDate(q.date) }, OR: [{ priceListId: null }, { priceListId: q.priceListId }] },
    });
    return rows.map(toPromo);
  }

  /**
   * M7: every unit price (min qty 1) of a price list valid on a date for a branch, keyed
   * `productId|uom` — a branch price wins over the all-branch one (CORE-R21), newest first.
   */
  async listPrices(db: Db, q: { companyId: string; priceListId: string; branchId: string; date?: string }): Promise<Map<string, string>> {
    const date = q.date ?? jakartaToday();
    const rows = await db.$queryRaw<{ product_id: string; uom_code: string; price: Prisma.Decimal }[]>`
      SELECT DISTINCT ON (i.product_id, i.uom_code) i.product_id, i.uom_code, i.price
      FROM core.price_list_items i JOIN core.price_lists pl ON pl.id = i.price_list_id AND pl.company_id = ${q.companyId}::uuid
      WHERE i.price_list_id = ${q.priceListId}::uuid AND i.min_qty = 1 AND i.valid_from <= ${date}::date
        AND i.branch_id IN (${ALL_BRANCHES}::uuid, ${q.branchId}::uuid)
      ORDER BY i.product_id, i.uom_code, (i.branch_id = ${q.branchId}::uuid) DESC, i.valid_from DESC`;
    return new Map(rows.map((r) => [`${r.product_id}|${r.uom_code}`, r.price.toFixed(2)]));
  }

  /** Current RETAIL price of each product's base unit (all branches, min qty 1). */
  async retailPrices(db: Db, companyId: string, products: { id: string; baseUom: string }[], date = jakartaToday()): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (products.length === 0) return out;
    const rows = await db.$queryRaw<{ product_id: string; price: Prisma.Decimal }[]>`
      SELECT DISTINCT ON (i.product_id) i.product_id, i.price
      FROM core.price_list_items i
      JOIN core.price_lists pl ON pl.id = i.price_list_id AND pl.company_id = ${companyId}::uuid AND pl.code = 'RETAIL'
      -- (product, base unit) pairs come from the caller: pricing never reads the products table.
      JOIN unnest(${products.map((p) => p.id)}::uuid[], ${products.map((p) => p.baseUom)}::text[]) AS k(product_id, uom_code)
        ON k.product_id = i.product_id AND k.uom_code = i.uom_code
      WHERE i.branch_id = ${ALL_BRANCHES}::uuid AND i.min_qty = 1 AND i.valid_from <= ${date}::date
      ORDER BY i.product_id, i.valid_from DESC`;
    for (const r of rows) out.set(r.product_id, r.price.toFixed(2));
    return out;
  }

  /**
   * Create or update the price for one key (list, product, unit, branch, min qty, valid from).
   * Updating a price that is already history is refused (CORE-R20).
   */
  async setPrice(tx: Tx, input: SetPriceInput): Promise<{ id: string; action: 'CREATE' | 'UPDATE' | 'UNCHANGED' }> {
    const key = {
      priceListId: input.priceListId,
      productId: input.productId,
      uomCode: input.uomCode,
      branchId: input.branchId ?? ALL_BRANCHES,
      minQty: new Prisma.Decimal(input.minQty),
      validFrom: asDate(input.validFrom),
    };
    const existing = await tx.priceListItem.findUnique({ where: { priceListId_productId_uomCode_branchId_minQty_validFrom: key } });
    if (existing) {
      if (existing.price.equals(new Prisma.Decimal(input.price))) return { id: existing.id, action: 'UNCHANGED' };
      assertEditable({ validFrom: input.validFrom }, jakartaToday());
      await tx.priceListItem.update({ where: { id: existing.id }, data: { price: new Prisma.Decimal(input.price), createdBy: input.actorId } });
      return { id: existing.id, action: 'UPDATE' };
    }
    const id = uuidv7();
    await tx.priceListItem.create({ data: { id, ...key, price: new Prisma.Decimal(input.price), createdBy: input.actorId } });
    return { id, action: 'CREATE' };
  }
}

export function toItem(r: { id: string; branchId: string; minQty: Prisma.Decimal; price: Prisma.Decimal; validFrom: Date }): PriceItem {
  return { id: r.id, branchId: r.branchId, minQty: r.minQty.toString(), price: r.price.toFixed(2), validFrom: toIsoDate(r.validFrom) };
}

/** Today's business date (Asia/Jakarta) — re-exported for other modules. */
export { jakartaToday } from '../domain/price.js';
