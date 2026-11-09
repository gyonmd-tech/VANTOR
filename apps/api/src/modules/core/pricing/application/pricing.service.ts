import { Injectable } from '@nestjs/common';
import { DomainError } from '@vantor/domain-kit';
import type {
  Paginated,
  PriceHistoryDto,
  PriceItemInputDto,
  PriceListDto,
  PriceListQuery,
  PriceRowDto,
  ResolvePriceQuery,
} from '@vantor/contracts';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../../platform/audit/audit.service.js';
import type { Actor } from '../../../../platform/auth/actor.js';
import { ProductsFacade } from '../../products/public/products.facade.js';
import { OrganizationFacade } from '../../organization/public/organization.facade.js';
import { ALL_BRANCHES, assertEditable, jakartaToday } from '../domain/price.js';
import { PricingFacade, toIsoDate } from '../public/pricing.facade.js';

type KeyRow = {
  product_id: string;
  uom_code: string;
  branch_id: string;
  min_qty: Prisma.Decimal;
  cur_price: Prisma.Decimal | null;
  cur_from: Date | null;
  next_id: string | null;
  next_price: Prisma.Decimal | null;
  next_from: Date | null;
};

@Injectable()
export class PricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly facade: PricingFacade,
    private readonly products: ProductsFacade,
    private readonly org: OrganizationFacade,
  ) {}

  async lists(actor: Actor): Promise<PriceListDto[]> {
    const rows = await this.prisma.priceList.findMany({ where: { companyId: actor.companyId }, orderBy: { code: 'desc' } });
    return rows
      .map((r) => ({ id: r.id, code: r.code, name: r.name, channel: r.channel as PriceListDto['channel'], isActive: r.isActive }))
      .sort((a, b) => (a.code === 'RETAIL' ? -1 : b.code === 'RETAIL' ? 1 : a.code.localeCompare(b.code)));
  }

  private async mustOwnList(db: Tx | PrismaService, actor: Actor, priceListId: string) {
    const pl = await db.priceList.findFirst({ where: { id: priceListId, companyId: actor.companyId } });
    if (!pl) throw new DomainError('CORE_PRICE_LIST_NOT_FOUND', 'Daftar harga tidak ditemukan.');
    return pl;
  }

  /** One row per price key with the price valid today and the next scheduled one. */
  async rows(actor: Actor, q: PriceListQuery): Promise<Paginated<PriceRowDto>> {
    await this.mustOwnList(this.prisma, actor, q.priceListId);
    const today = jakartaToday();
    const productFilter = q.q ? await this.products.search(this.prisma, actor.companyId, q.q) : null;
    if (productFilter && productFilter.length === 0) return { data: [], meta: { page: q.page, pageSize: q.pageSize, total: 0 } };
    const branchIds = q.branchId ? [ALL_BRANCHES, q.branchId] : null;

    const where = Prisma.sql`
      i.price_list_id = ${q.priceListId}::uuid
      ${productFilter ? Prisma.sql`AND i.product_id = ANY(${productFilter}::uuid[])` : Prisma.empty}
      ${branchIds ? Prisma.sql`AND i.branch_id = ANY(${branchIds}::uuid[])` : Prisma.empty}`;

    const [counted] = await this.prisma.$queryRaw<{ total: bigint }[]>`
      SELECT count(*) AS total FROM (
        SELECT DISTINCT product_id, uom_code, branch_id, min_qty FROM core.price_list_items i WHERE ${where}
      ) k`;

    const rows = await this.prisma.$queryRaw<KeyRow[]>`
      WITH keys AS (
        SELECT DISTINCT i.product_id, i.uom_code, i.branch_id, i.min_qty FROM core.price_list_items i WHERE ${where}
      )
      SELECT k.product_id, k.uom_code, k.branch_id, k.min_qty,
        cur.price AS cur_price, cur.valid_from AS cur_from,
        nxt.id AS next_id, nxt.price AS next_price, nxt.valid_from AS next_from
      FROM keys k
      LEFT JOIN LATERAL (
        SELECT price, valid_from FROM core.price_list_items i
        WHERE i.price_list_id = ${q.priceListId}::uuid AND i.product_id = k.product_id AND i.uom_code = k.uom_code
          AND i.branch_id = k.branch_id AND i.min_qty = k.min_qty AND i.valid_from <= ${today}::date
        ORDER BY valid_from DESC LIMIT 1) cur ON true
      LEFT JOIN LATERAL (
        SELECT id, price, valid_from FROM core.price_list_items i
        WHERE i.price_list_id = ${q.priceListId}::uuid AND i.product_id = k.product_id AND i.uom_code = k.uom_code
          AND i.branch_id = k.branch_id AND i.min_qty = k.min_qty AND i.valid_from > ${today}::date
        ORDER BY valid_from ASC LIMIT 1) nxt ON true
      ORDER BY k.product_id, k.uom_code, k.branch_id, k.min_qty
      LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`;

    const products = await this.products.byIds(this.prisma, actor.companyId, rows.map((r) => r.product_id));
    const branches = await this.org.branchSummary(this.prisma, actor.companyId, rows.map((r) => r.branch_id).filter((b) => b !== ALL_BRANCHES));
    const data: PriceRowDto[] = rows
      .map((r) => {
        const p = products.get(r.product_id);
        const b = r.branch_id === ALL_BRANCHES ? null : branches.get(r.branch_id);
        return {
          product: { id: r.product_id, code: p?.code ?? '?', name: p?.name ?? '?' },
          uomCode: r.uom_code,
          branch: b ? { id: b.id, code: b.code } : null,
          minQty: r.min_qty.toString(),
          current: r.cur_price ? { price: r.cur_price.toFixed(2), validFrom: toIsoDate(r.cur_from!) } : null,
          next: r.next_price ? { id: r.next_id!, price: r.next_price.toFixed(2), validFrom: toIsoDate(r.next_from!) } : null,
        };
      })
      .sort((a, b) => a.product.code.localeCompare(b.product.code) || a.uomCode.localeCompare(b.uomCode));
    return { data, meta: { page: q.page, pageSize: q.pageSize, total: Number(counted?.total ?? 0) } };
  }

  async history(actor: Actor, productId: string): Promise<PriceHistoryDto[]> {
    const today = jakartaToday();
    const rows = await this.prisma.priceListItem.findMany({
      where: { productId, priceList: { companyId: actor.companyId } },
      include: { priceList: { select: { code: true } } },
      orderBy: [{ priceList: { code: 'asc' } }, { uomCode: 'asc' }, { branchId: 'asc' }, { minQty: 'asc' }, { validFrom: 'desc' }],
    });
    const branches = await this.org.branchSummary(this.prisma, actor.companyId, rows.map((r) => r.branchId).filter((b) => b !== ALL_BRANCHES));
    // The newest past-or-today item per key is CURRENT; older ones are PAST; future ones SCHEDULED.
    const seenCurrent = new Set<string>();
    return rows.map((r) => {
      const from = toIsoDate(r.validFrom);
      const key = `${r.priceListId}|${r.uomCode}|${r.branchId}|${r.minQty.toString()}`;
      let status: PriceHistoryDto['status'] = 'SCHEDULED';
      if (from <= today) {
        status = seenCurrent.has(key) ? 'PAST' : 'CURRENT';
        seenCurrent.add(key);
      }
      return {
        id: r.id,
        priceList: { code: r.priceList.code },
        uomCode: r.uomCode,
        branch: r.branchId === ALL_BRANCHES ? null : { code: branches.get(r.branchId)?.code ?? '?' },
        minQty: r.minQty.toString(),
        price: r.price.toFixed(2),
        validFrom: from,
        status,
      };
    });
  }

  /** Schedule (or correct today's/future) price. Past prices are history (CORE-R20). */
  setPrice(actor: Actor, dto: PriceItemInputDto) {
    return this.prisma.tx(async (tx) => {
      await this.mustOwnList(tx, actor, dto.priceListId);
      assertEditable({ validFrom: dto.validFrom }, jakartaToday());
      const product = (await this.products.byIds(tx, actor.companyId, [dto.productId])).get(dto.productId);
      if (!product) throw new DomainError('CORE_PRODUCT_NOT_FOUND', 'Produk tidak ditemukan.');
      if (!product.uoms.includes(dto.uomCode)) {
        throw new DomainError('CORE_UOM_NOT_FOUND', `Produk ${product.code} tidak punya satuan ${dto.uomCode}.`);
      }
      if (dto.branchId && !(await this.org.allBelong(tx, actor.companyId, [dto.branchId]))) {
        throw new DomainError('CORE_BRANCH_NOT_FOUND', 'Cabang tidak ditemukan.');
      }
      const r = await this.facade.setPrice(tx, { ...dto, companyId: actor.companyId, actorId: actor.userId });
      if (r.action !== 'UNCHANGED') {
        await this.audit.record(tx, actor, { action: r.action === 'CREATE' ? 'CREATE' : 'UPDATE', entity: 'core.price', entityId: r.id, after: dto });
      }
      return r;
    });
  }

  /** Only scheduled (future) prices can be cancelled. */
  removeScheduled(actor: Actor, id: string) {
    return this.prisma.tx(async (tx) => {
      const item = await tx.priceListItem.findFirst({ where: { id, priceList: { companyId: actor.companyId } } });
      if (!item) throw new DomainError('CORE_PRICE_NOT_FOUND', 'Harga tidak ditemukan.');
      if (toIsoDate(item.validFrom) <= jakartaToday()) {
        throw new DomainError('CORE_PRICE_HISTORY_IMMUTABLE', 'Hanya harga terjadwal (belum berlaku) yang bisa dibatalkan.');
      }
      await tx.priceListItem.delete({ where: { id } });
      await this.audit.record(tx, actor, { action: 'DELETE', entity: 'core.price', entityId: id, before: { price: item.price.toFixed(2), validFrom: toIsoDate(item.validFrom) } });
    });
  }

  async resolve(actor: Actor, q: ResolvePriceQuery) {
    await this.mustOwnList(this.prisma, actor, q.priceListId);
    const r = await this.facade.resolve(this.prisma, { ...q, companyId: actor.companyId, branchId: q.branchId ?? null });
    return r ? { price: r.price, validFrom: r.validFrom, minQty: r.minQty, branchSpecific: r.branchSpecific } : null;
  }
}
