import { Injectable, OnModuleInit } from '@nestjs/common';
import { Quantity, uuidv7 } from '@vantor/domain-kit';
import { uomCodeSchema, type ImportColumnDto } from '@vantor/contracts';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../../platform/prisma/prisma.service.js';
import type { Actor } from '../../../../platform/auth/actor.js';
import { CellErrors, parseDate, parseDecimal } from '../../../../platform/datahub/cells.js';
import { DataHubRegistry, markDuplicates, type DataImporter, type PlannedRow, type RawRow } from '../../../../platform/datahub/importer.js';
import { ProductsFacade } from '../../products/public/products.facade.js';
import { OrganizationFacade } from '../../organization/public/organization.facade.js';
import { ALL_BRANCHES, jakartaToday } from '../domain/price.js';
import { PricingFacade, toIsoDate } from '../public/pricing.facade.js';

type Parsed = { listId: string; productId: string; uomCode: string; branchId: string | null; minQty: string; price: string; validFrom: string };

/** Data Hub importer for effective-dated prices (ADR-011, ADR-012). */
@Injectable()
export class PricesImporter implements DataImporter, OnModuleInit {
  readonly entity = 'prices' as const;
  readonly label = 'Daftar harga';
  readonly columns: ImportColumnDto[] = [
    { key: 'daftar_harga', header: 'daftar_harga', required: true, example: 'GROSIR-1', note: 'RETAIL, GROSIR-1, atau GROSIR-2' },
    { key: 'kode_produk', header: 'kode_produk', required: true, example: 'MIE-GRG-85' },
    { key: 'satuan', header: 'satuan', required: true, example: 'DUS', note: 'Satuan yang sudah ada di produk' },
    { key: 'cabang', header: 'cabang', required: false, example: '', note: 'Kode cabang; kosong = semua cabang' },
    { key: 'min_qty', header: 'min_qty', required: false, example: '1', note: 'Harga berlaku mulai jumlah ini; kosong = 1' },
    { key: 'harga', header: 'harga', required: true, example: '112000', note: 'Rupiah, tanpa pemisah ribuan' },
    { key: 'berlaku_mulai', header: 'berlaku_mulai', required: true, example: '2026-12-01', note: 'YYYY-MM-DD; harga lama tidak bisa diubah' },
  ];

  constructor(
    private readonly registry: DataHubRegistry,
    private readonly prisma: PrismaService,
    private readonly products: ProductsFacade,
    private readonly org: OrganizationFacade,
    private readonly pricing: PricingFacade,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  private async parse(tx: Tx | PrismaService, actor: Actor, rows: RawRow[]) {
    const lists = new Map((await tx.priceList.findMany({ where: { companyId: actor.companyId } })).map((l) => [l.code.toUpperCase(), l.id]));
    const products = await this.products.byCodes(tx, actor.companyId, rows.map((r) => r.values.kode_produk ?? ''));
    const branches = await this.org.branchIdsByCode(tx, actor.companyId);
    return rows.map((r) => {
      const c = new CellErrors();
      const v = r.values;
      const listCode = c.require(v.daftar_harga, 'daftar_harga').toUpperCase();
      const listId = listCode ? lists.get(listCode) : undefined;
      if (listCode && !listId) c.errors.push(`daftar_harga "${listCode}" tidak dikenal`);
      const code = c.require(v.kode_produk, 'kode_produk').toUpperCase();
      const product = code ? products.get(code) : undefined;
      if (code && !product) c.errors.push(`Produk ${code} tidak ditemukan (impor produk dulu)`);
      const uom = uomCodeSchema.safeParse(v.satuan ?? '');
      if (!uom.success) c.errors.push(`satuan: "${v.satuan ?? ''}" tidak valid`);
      else if (product && !product.uoms.includes(uom.data)) c.errors.push(`Produk ${code} tidak punya satuan ${uom.data}`);
      const branchCode = (v.cabang ?? '').trim().toUpperCase();
      const branchId = branchCode ? branches.get(branchCode) : null;
      if (branchCode && !branchId) c.errors.push(`cabang "${branchCode}" tidak ditemukan`);
      const minQty = c.take(parseDecimal(v.min_qty, 'min_qty', 4, { min: 1 })) ?? '1';
      const price = c.take(parseDecimal(v.harga, 'harga', 2, { required: true, min: 0 }));
      const validFrom = c.take(parseDate(v.berlaku_mulai, 'berlaku_mulai'));
      const parsed: Parsed | null =
        c.errors.length === 0
          ? { listId: listId!, productId: product!.id, uomCode: uom.data!, branchId: branchId ?? null, minQty: Quantity.of(minQty!).toString(), price: price!, validFrom: validFrom! }
          : null;
      const key = [listCode, code, v.satuan?.toUpperCase(), branchCode || '*', minQty, validFrom].join('/');
      return { row: r, parsed, errors: c.errors, key };
    });
  }

  async plan(tx: Tx, actor: Actor, rows: RawRow[]): Promise<PlannedRow[]> {
    const parsed = await this.parse(tx, actor, rows);
    const productIds = [...new Set(parsed.flatMap((p) => (p.parsed ? [p.parsed.productId] : [])))];
    const existing = productIds.length
      ? await tx.priceListItem.findMany({ where: { productId: { in: productIds }, priceList: { companyId: actor.companyId } } })
      : [];
    const keyOf = (x: { priceListId: string; productId: string; uomCode: string; branchId: string; minQty: string; validFrom: string }) =>
      [x.priceListId, x.productId, x.uomCode, x.branchId, Quantity.of(x.minQty).toString(), x.validFrom].join('|');
    const index = new Map(existing.map((e) => [keyOf({ ...e, minQty: e.minQty.toString(), validFrom: toIsoDate(e.validFrom) }), e]));
    const today = jakartaToday();

    const plan = parsed.map(({ row, parsed: p, errors, key }): PlannedRow => {
      if (!p) return { rowNo: row.rowNo, key, action: 'ERROR', errors };
      const cur = index.get(keyOf({ priceListId: p.listId, productId: p.productId, uomCode: p.uomCode, branchId: p.branchId ?? ALL_BRANCHES, minQty: p.minQty, validFrom: p.validFrom }));
      if (!cur) {
        if (p.validFrom < today) {
          return { rowNo: row.rowNo, key, action: 'ERROR', errors: [`berlaku_mulai ${p.validFrom} sudah lewat; harga baru harus mulai hari ini (${today}) atau nanti`] };
        }
        return { rowNo: row.rowNo, key, action: 'CREATE', errors: [] };
      }
      if (cur.price.equals(new Prisma.Decimal(p.price))) return { rowNo: row.rowNo, key, action: 'UNCHANGED', errors: [] };
      if (p.validFrom < today) {
        return { rowNo: row.rowNo, key, action: 'ERROR', errors: [`Harga berlaku ${p.validFrom} sudah menjadi riwayat dan tidak bisa diubah (CORE-R20)`] };
      }
      return { rowNo: row.rowNo, key, action: 'UPDATE', errors: [], changes: { harga: { from: cur.price.toFixed(2), to: p.price } } };
    });
    return markDuplicates(plan);
  }

  async apply(tx: Tx, actor: Actor, rows: RawRow[], plan: PlannedRow[]) {
    const parsed = await this.parse(tx, actor, rows);
    const action = new Map(plan.map((p) => [p.rowNo, p.action]));
    // New prices go in one bulk insert (thousands of rows); the plan already proved they don't exist.
    const creates = parsed.filter((x) => x.parsed && action.get(x.row.rowNo) === 'CREATE').map((x) => x.parsed!);
    for (let k = 0; k < creates.length; k += 1000) {
      await tx.priceListItem.createMany({
        data: creates.slice(k, k + 1000).map((p) => ({
          id: uuidv7(),
          priceListId: p.listId,
          productId: p.productId,
          uomCode: p.uomCode,
          branchId: p.branchId ?? ALL_BRANCHES,
          minQty: new Prisma.Decimal(p.minQty),
          price: new Prisma.Decimal(p.price),
          validFrom: new Date(`${p.validFrom}T00:00:00Z`),
          createdBy: actor.userId,
        })),
      });
    }
    for (const { row, parsed: p } of parsed) {
      if (!p || action.get(row.rowNo) !== 'UPDATE') continue;
      await this.pricing.setPrice(tx, {
        companyId: actor.companyId,
        priceListId: p.listId,
        productId: p.productId,
        uomCode: p.uomCode,
        branchId: p.branchId,
        minQty: p.minQty,
        price: p.price,
        validFrom: p.validFrom,
        actorId: actor.userId,
      });
    }
    return {};
  }

  async exportRows(actor: Actor): Promise<Record<string, string>[]> {
    const items = await this.prisma.priceListItem.findMany({
      where: { priceList: { companyId: actor.companyId } },
      include: { priceList: { select: { code: true } } },
      orderBy: [{ productId: 'asc' }, { validFrom: 'asc' }],
    });
    const products = await this.products.byIds(this.prisma, actor.companyId, items.map((i) => i.productId));
    const branches = await this.org.branchSummary(this.prisma, actor.companyId, items.map((i) => i.branchId).filter((b) => b !== ALL_BRANCHES));
    return items.map((i) => ({
      daftar_harga: i.priceList.code,
      kode_produk: products.get(i.productId)?.code ?? '',
      satuan: i.uomCode,
      cabang: i.branchId === ALL_BRANCHES ? '' : (branches.get(i.branchId)?.code ?? ''),
      min_qty: Quantity.of(i.minQty.toString()).raw.toString(),
      harga: i.price.toFixed(2).replace(/\.00$/, ''),
      berlaku_mulai: toIsoDate(i.validFrom),
    }));
  }
}
