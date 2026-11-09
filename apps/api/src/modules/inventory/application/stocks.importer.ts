import { Injectable, OnModuleInit } from '@nestjs/common';
import { Money, Quantity, uuidv7 } from '@vantor/domain-kit';
import type { ImportColumnDto } from '@vantor/contracts';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { CellErrors, parseDate, parseDecimal } from '../../../platform/datahub/cells.js';
import { DataHubRegistry, markDuplicates, type DataImporter, type PlannedRow, type RawRow } from '../../../platform/datahub/importer.js';
import { OrganizationFacade, type LocationInfo } from '../../core/organization/public/organization.facade.js';
import { ProductsFacade } from '../../core/products/public/products.facade.js';
import { NIL_BATCH, warehouseKind } from '../domain/stock.js';
import { StockEngine, type PostLine } from './stock-engine.js';

type Parsed = {
  productId: string;
  locationId: string;
  warehouseId: string;
  /** Batch number to resolve/create (warehouse + batch-tracked product only). */
  batchNo: string | null;
  expiryDate: string | null;
  qtyBase: string;
  costBase: string;
};

/**
 * Opening stock (spec C4, INV-R08): one row per warehouse × rack × product × batch. A key that already
 * has an identical opening is UNCHANGED (re-import is safe); any other movement on it is an error —
 * corrections go through an adjustment.
 */
@Injectable()
export class StocksImporter implements DataImporter, OnModuleInit {
  readonly entity = 'stocks' as const;
  readonly label = 'Stok awal';
  readonly columns: ImportColumnDto[] = [
    { key: 'gudang', header: 'gudang', required: true, example: 'GD-CKR', note: 'Kode gudang' },
    { key: 'rak', header: 'rak', required: true, example: 'A-01-01', note: 'Kode lokasi rak di gudang itu' },
    { key: 'kode_produk', header: 'kode_produk', required: true, example: 'MIE-GRG-85' },
    { key: 'satuan', header: 'satuan', required: false, example: 'DUS', note: 'Kosong = satuan dasar' },
    { key: 'qty', header: 'qty', required: true, example: '20', note: 'Dalam satuan di kolom satuan' },
    { key: 'batch', header: 'batch', required: false, example: 'B2611A', note: 'Wajib di gudang pusat untuk produk lacak batch; diabaikan di toko' },
    { key: 'ed', header: 'ed', required: false, example: '2027-05-31', note: 'Tanggal kedaluwarsa batch (YYYY-MM-DD)' },
    { key: 'harga_pokok', header: 'harga_pokok', required: true, example: '108000', note: 'Rupiah per satuan di kolom satuan' },
  ];

  constructor(
    private readonly registry: DataHubRegistry,
    private readonly prisma: PrismaService,
    private readonly products: ProductsFacade,
    private readonly org: OrganizationFacade,
    private readonly engine: StockEngine,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  private async parse(tx: Tx, actor: Actor, rows: RawRow[]) {
    const products = await this.products.stockInfoByCodes(tx, actor.companyId, rows.map((r) => r.values.kode_produk ?? ''));
    const whByCode = await this.org.warehouseIdsByCode(tx, actor.companyId);
    const warehouses = await this.org.warehouses(tx, actor.companyId);
    const locs = await this.org.locationsOf(tx, actor.companyId, [...warehouses.keys()]);
    const locByKey = new Map<string, LocationInfo>(locs.map((l) => [`${l.warehouseId}|${l.code.toUpperCase()}`, l]));

    return rows.map((r) => {
      const c = new CellErrors();
      const v = r.values;
      const whCode = c.require(v.gudang, 'gudang').toUpperCase();
      const whId = whCode ? whByCode.get(whCode) : undefined;
      if (whCode && !whId) c.errors.push(`gudang "${whCode}" tidak ditemukan`);
      const rak = c.require(v.rak, 'rak').toUpperCase();
      const loc = whId && rak ? locByKey.get(`${whId}|${rak}`) : undefined;
      if (whId && rak && !loc) c.errors.push(`rak "${rak}" tidak ada di gudang ${whCode}`);
      if (loc && loc.type === 'TRANSIT') c.errors.push('rak TRANSIT dikelola sistem');
      const code = c.require(v.kode_produk, 'kode_produk').toUpperCase();
      const p = code ? products.get(code) : undefined;
      if (code && !p) c.errors.push(`Produk ${code} tidak ditemukan (impor produk dulu)`);
      const uom = (v.satuan ?? '').trim().toUpperCase() || p?.baseUom || '';
      const factor = p ? p.factors.get(uom) : undefined;
      if (p && !factor) c.errors.push(`Produk ${code} tidak punya satuan ${uom}`);
      const qty = c.take(parseDecimal(v.qty, 'qty', 4, { required: true, min: 0 }));
      if (qty !== undefined && qty !== null && !Quantity.of(qty).isPositive()) c.errors.push('qty harus lebih dari 0');
      const cost = c.take(parseDecimal(v.harga_pokok, 'harga_pokok', 4, { required: true, min: 0 }));
      const edRaw = (v.ed ?? '').trim();
      const ed = edRaw ? c.take(parseDate(edRaw, 'ed')) : null;

      const wh = whId ? warehouses.get(whId) : undefined;
      const usesBatch = !!wh && !!p && warehouseKind(wh.branchKind) === 'WAREHOUSE' && p.trackBatch;
      const batchNo = (v.batch ?? '').trim().toUpperCase() || null;
      if (usesBatch && !batchNo) c.errors.push(`Produk ${code} dilacak per batch: isi kolom batch`);
      if (batchNo && batchNo.length > 40) c.errors.push('batch maksimal 40 karakter');

      const key = [whCode, rak, code, usesBatch ? (batchNo ?? '') : '-'].join('/');
      const parsed: Parsed | null =
        c.errors.length === 0
          ? {
              productId: p!.id,
              locationId: loc!.id,
              warehouseId: whId!,
              batchNo: usesBatch ? batchNo : null,
              expiryDate: usesBatch ? (ed ?? null) : null,
              qtyBase: Quantity.of(qty!).toBase(factor!).toString(),
              costBase: Money.of(cost!).dividedBy(factor!).raw.toDecimalPlaces(4).toFixed(4),
            }
          : null;
      return { row: r, parsed, errors: c.errors, key };
    });
  }

  async plan(tx: Tx, actor: Actor, rows: RawRow[]): Promise<PlannedRow[]> {
    const parsed = await this.parse(tx, actor, rows);
    const ok = parsed.flatMap((x) => (x.parsed ? [x.parsed] : []));
    const batches = await this.batchIds(tx, ok);
    const existing = await this.existingMovements(tx, ok, batches);

    const plan = parsed.map(({ row, parsed: p, errors, key }): PlannedRow => {
      if (!p) return { rowNo: row.rowNo, key, action: 'ERROR', errors };
      const batchId = p.batchNo ? (batches.get(`${p.productId}|${p.batchNo}`) ?? null) : NIL_BATCH;
      const cur = batchId ? existing.get(`${p.productId}|${p.locationId}|${batchId}`) : undefined;
      if (!cur) return { rowNo: row.rowNo, key, action: 'CREATE', errors: [] };
      if (cur.other) return { rowNo: row.rowNo, key, action: 'ERROR', errors: ['Sudah ada pergerakan stok untuk kombinasi ini; koreksi lewat penyesuaian (INV-R08)'] };
      if (Quantity.of(cur.qty).equals(p.qtyBase) && Money.of(cur.cost).equals(p.costBase)) return { rowNo: row.rowNo, key, action: 'UNCHANGED', errors: [] };
      return {
        rowNo: row.rowNo,
        key,
        action: 'ERROR',
        errors: [`Stok awal sudah tercatat (qty ${Quantity.of(cur.qty).toString()}); koreksi lewat penyesuaian`],
      };
    });
    return markDuplicates(plan);
  }

  async apply(tx: Tx, actor: Actor, rows: RawRow[], plan: PlannedRow[]) {
    const parsed = await this.parse(tx, actor, rows);
    const action = new Map(plan.map((p) => [p.rowNo, p.action]));
    const creates = parsed.filter((x) => x.parsed && action.get(x.row.rowNo) === 'CREATE').map((x) => x.parsed!);
    if (creates.length === 0) return {};
    const lines: PostLine[] = [];
    for (const p of creates) {
      const batchId = p.batchNo ? await this.engine.ensureBatch(tx, actor.companyId, p.productId, p.batchNo, p.expiryDate) : null;
      lines.push({ productId: p.productId, locationId: p.locationId, batchId, qtyBase: p.qtyBase, unitCost: p.costBase });
    }
    // One posting per warehouse so each StockPosted event carries one branch.
    const byWh = new Map<string, PostLine[]>();
    creates.forEach((p, i) => byWh.set(p.warehouseId, [...(byWh.get(p.warehouseId) ?? []), lines[i]!]));
    const whs = await this.org.warehouses(tx, actor.companyId, [...byWh.keys()]);
    const notes: string[] = [];
    for (const [whId, whLines] of byWh) {
      const r = await this.engine.post(tx, actor, {
        movementType: 'OPENING',
        sourceType: 'OPENING',
        sourceId: uuidv7(),
        sourceNo: `STOK-AWAL/${whs.get(whId)?.code ?? ''}`,
        lines: whLines,
      });
      notes.push(`${whs.get(whId)?.code}: ${whLines.length} baris, nilai ${Money.of(r.value).format()}`);
    }
    return { notes };
  }

  async exportRows(actor: Actor): Promise<Record<string, string>[]> {
    const rows = await this.prisma.$queryRaw<
      { product_id: string; location_id: string; warehouse_id: string; batch_no: string | null; expiry_date: Date | null; qty: { toString(): string }; cost: { toString(): string } }[]
    >`
      SELECT m.product_id, m.location_id, m.warehouse_id, b.batch_no, b.expiry_date, SUM(m.qty_base) AS qty, MAX(m.unit_cost) AS cost
      FROM inventory.stock_movements m LEFT JOIN inventory.batches b ON b.id = m.batch_id
      WHERE m.company_id = ${actor.companyId}::uuid AND m.movement_type = 'OPENING'
      GROUP BY m.product_id, m.location_id, m.warehouse_id, b.batch_no, b.expiry_date`;
    const products = await this.products.byIds(this.prisma, actor.companyId, rows.map((r) => r.product_id));
    const whs = await this.org.warehouses(this.prisma, actor.companyId);
    const locs = await this.org.locations(this.prisma, actor.companyId, rows.map((r) => r.location_id));
    return rows
      .map((r) => ({
        gudang: whs.get(r.warehouse_id)?.code ?? '',
        rak: locs.get(r.location_id)?.code ?? '',
        kode_produk: products.get(r.product_id)?.code ?? '',
        satuan: products.get(r.product_id)?.baseUom ?? '',
        qty: Quantity.of(r.qty.toString()).raw.toString(),
        batch: r.batch_no ?? '',
        ed: r.expiry_date ? r.expiry_date.toISOString().slice(0, 10) : '',
        harga_pokok: Money.of(r.cost.toString()).raw.toString(),
      }))
      .sort((a, b) => (a.gudang + a.kode_produk + a.rak + a.batch < b.gudang + b.kode_produk + b.rak + b.batch ? -1 : 1));
  }

  // ── internals ────────────────────────────────────────────────────────────
  private async batchIds(tx: Tx, rows: Parsed[]): Promise<Map<string, string>> {
    const wanted = rows.filter((r) => r.batchNo);
    if (wanted.length === 0) return new Map();
    const found = await tx.batch.findMany({
      where: { productId: { in: [...new Set(wanted.map((r) => r.productId))] }, batchNo: { in: [...new Set(wanted.map((r) => r.batchNo!))] } },
      select: { id: true, productId: true, batchNo: true },
    });
    return new Map(found.map((b) => [`${b.productId}|${b.batchNo}`, b.id]));
  }

  /** Per key: opening qty & cost, and whether any non-opening movement exists. */
  private async existingMovements(tx: Tx, rows: Parsed[], batches: Map<string, string>) {
    const keys = rows.flatMap((r) => {
      const b = r.batchNo ? batches.get(`${r.productId}|${r.batchNo}`) : NIL_BATCH;
      return b ? [{ p: r.productId, l: r.locationId, b }] : [];
    });
    const m = new Map<string, { qty: string; cost: string; other: boolean }>();
    if (keys.length === 0) return m;
    const found = await tx.$queryRaw<{ product_id: string; location_id: string; batch_id: string; opening: { toString(): string } | null; cost: { toString(): string } | null; other: bigint }[]>`
      SELECT s.product_id, s.location_id, s.batch_id,
             SUM(s.qty_base) FILTER (WHERE s.movement_type = 'OPENING') AS opening,
             MAX(s.unit_cost) FILTER (WHERE s.movement_type = 'OPENING') AS cost,
             COUNT(*) FILTER (WHERE s.movement_type <> 'OPENING') AS other
      FROM inventory.stock_movements s
      JOIN unnest(${keys.map((k) => k.p)}::uuid[], ${keys.map((k) => k.l)}::uuid[], ${keys.map((k) => k.b)}::uuid[]) AS k(p, l, b)
        ON s.product_id = k.p AND s.location_id = k.l AND s.batch_id = k.b
      GROUP BY s.product_id, s.location_id, s.batch_id`;
    for (const f of found) {
      m.set(`${f.product_id}|${f.location_id}|${f.batch_id}`, { qty: f.opening?.toString() ?? '0', cost: f.cost?.toString() ?? '0', other: f.other > 0n });
    }
    return m;
  }
}
