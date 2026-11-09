import { Injectable, OnModuleInit } from '@nestjs/common';
import { Quantity, uuidv7 } from '@vantor/domain-kit';
import type { ImportColumnDto } from '@vantor/contracts';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { CellErrors, parseDecimal } from '../../../platform/datahub/cells.js';
import { DataHubRegistry, markDuplicates, type DataImporter, type PlannedRow, type RawRow } from '../../../platform/datahub/importer.js';
import { OrganizationFacade } from '../../core/organization/public/organization.facade.js';
import { ProductsFacade } from '../../core/products/public/products.facade.js';

type Parsed = { productId: string; warehouseId: string; minQty: string; maxQty: string };

/** Reorder points min/max per product × warehouse, in base units (spec C9). */
@Injectable()
export class ReorderImporter implements DataImporter, OnModuleInit {
  readonly entity = 'reorder' as const;
  readonly label = 'Titik pesan ulang (min/max)';
  readonly columns: ImportColumnDto[] = [
    { key: 'gudang', header: 'gudang', required: true, example: 'GD-BKS', note: 'Kode gudang' },
    { key: 'kode_produk', header: 'kode_produk', required: true, example: 'MIE-GRG-85' },
    { key: 'min', header: 'min', required: true, example: '40', note: 'Satuan dasar; di bawah ini = perlu dipesan' },
    { key: 'max', header: 'max', required: true, example: '200', note: 'Satuan dasar; pesan sampai jumlah ini' },
  ];

  constructor(
    private readonly registry: DataHubRegistry,
    private readonly prisma: PrismaService,
    private readonly products: ProductsFacade,
    private readonly org: OrganizationFacade,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  private async parse(tx: Tx, actor: Actor, rows: RawRow[]) {
    const products = await this.products.byCodes(tx, actor.companyId, rows.map((r) => r.values.kode_produk ?? ''));
    const whs = await this.org.warehouseIdsByCode(tx, actor.companyId);
    return rows.map((r) => {
      const c = new CellErrors();
      const v = r.values;
      const whCode = c.require(v.gudang, 'gudang').toUpperCase();
      const whId = whCode ? whs.get(whCode) : undefined;
      if (whCode && !whId) c.errors.push(`gudang "${whCode}" tidak ditemukan`);
      const code = c.require(v.kode_produk, 'kode_produk').toUpperCase();
      const p = code ? products.get(code) : undefined;
      if (code && !p) c.errors.push(`Produk ${code} tidak ditemukan`);
      const min = c.take(parseDecimal(v.min, 'min', 4, { required: true, min: 0 }));
      const max = c.take(parseDecimal(v.max, 'max', 4, { required: true, min: 0 }));
      if (min && max && Quantity.of(min).greaterThan(max)) c.errors.push('max harus ≥ min');
      const parsed: Parsed | null =
        c.errors.length === 0 ? { productId: p!.id, warehouseId: whId!, minQty: Quantity.of(min!).toString(), maxQty: Quantity.of(max!).toString() } : null;
      return { row: r, parsed, errors: c.errors, key: `${whCode}/${code}` };
    });
  }

  async plan(tx: Tx, actor: Actor, rows: RawRow[]): Promise<PlannedRow[]> {
    const parsed = await this.parse(tx, actor, rows);
    const existing = await tx.reorderRule.findMany({ where: { companyId: actor.companyId } });
    const index = new Map(existing.map((e) => [`${e.productId}|${e.warehouseId}`, e]));
    return markDuplicates(
      parsed.map(({ row, parsed: p, errors, key }): PlannedRow => {
        if (!p) return { rowNo: row.rowNo, key, action: 'ERROR', errors };
        const cur = index.get(`${p.productId}|${p.warehouseId}`);
        if (!cur) return { rowNo: row.rowNo, key, action: 'CREATE', errors: [] };
        const changes: Record<string, { from: unknown; to: unknown }> = {};
        if (!Quantity.of(cur.minQty.toString()).equals(p.minQty)) changes.min = { from: cur.minQty.toFixed(4), to: p.minQty };
        if (!Quantity.of(cur.maxQty.toString()).equals(p.maxQty)) changes.max = { from: cur.maxQty.toFixed(4), to: p.maxQty };
        return Object.keys(changes).length ? { rowNo: row.rowNo, key, action: 'UPDATE', errors: [], changes } : { rowNo: row.rowNo, key, action: 'UNCHANGED', errors: [] };
      }),
    );
  }

  async apply(tx: Tx, actor: Actor, rows: RawRow[], plan: PlannedRow[]) {
    const parsed = await this.parse(tx, actor, rows);
    const action = new Map(plan.map((p) => [p.rowNo, p.action]));
    const creates = parsed.filter((x) => x.parsed && action.get(x.row.rowNo) === 'CREATE').map((x) => x.parsed!);
    for (let k = 0; k < creates.length; k += 1000) {
      await tx.reorderRule.createMany({ data: creates.slice(k, k + 1000).map((p) => ({ id: uuidv7(), companyId: actor.companyId, ...p })) });
    }
    for (const { row, parsed: p } of parsed) {
      if (!p || action.get(row.rowNo) !== 'UPDATE') continue;
      await tx.reorderRule.update({ where: { productId_warehouseId: { productId: p.productId, warehouseId: p.warehouseId } }, data: { minQty: p.minQty, maxQty: p.maxQty } });
    }
    return {};
  }

  async exportRows(actor: Actor): Promise<Record<string, string>[]> {
    const rules = await this.prisma.reorderRule.findMany({ where: { companyId: actor.companyId } });
    const products = await this.products.byIds(this.prisma, actor.companyId, rules.map((r) => r.productId));
    const whs = await this.org.warehouses(this.prisma, actor.companyId);
    return rules
      .map((r) => ({
        gudang: whs.get(r.warehouseId)?.code ?? '',
        kode_produk: products.get(r.productId)?.code ?? '',
        min: Quantity.of(r.minQty.toString()).raw.toString(),
        max: Quantity.of(r.maxQty.toString()).raw.toString(),
      }))
      .sort((a, b) => (a.gudang + a.kode_produk < b.gudang + b.kode_produk ? -1 : 1));
  }
}
