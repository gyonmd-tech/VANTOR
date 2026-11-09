import { Injectable, OnModuleInit } from '@nestjs/common';
import { Quantity, uuidv7 } from '@vantor/domain-kit';
import { barcodeSchema, productCodeSchema, uomCodeSchema, type ImportColumnDto } from '@vantor/contracts';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../../platform/prisma/prisma.service.js';
import type { Actor } from '../../../../platform/auth/actor.js';
import { CellErrors, parseBool, parseDecimal } from '../../../../platform/datahub/cells.js';
import { DataHubRegistry, markDuplicates, type DataImporter, type PlannedRow, type RawRow } from '../../../../platform/datahub/importer.js';
import { validateUoms, type Uom } from '../domain/product.js';

type Parsed = {
  code: string;
  name: string;
  category: string;
  brand: string | null;
  baseUom: string;
  extra: { uomCode: string; factor: string }[];
  barcodes: { code: string; uomCode: string }[];
  purchaseUom: string;
  salesUom: string;
  trackBatch: boolean;
  isActive: boolean;
};

const normCode = (name: string) => name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'LAIN';

/**
 * Data Hub importer for products with units and barcodes (ADR-011). Units and barcodes in the file
 * are added/updated; units not in the file are kept (never silently deleted).
 */
@Injectable()
export class ProductsImporter implements DataImporter, OnModuleInit {
  readonly entity = 'products' as const;
  readonly label = 'Produk (satuan & barcode)';
  readonly columns: ImportColumnDto[] = [
    { key: 'kode', header: 'kode', required: true, example: 'MIE-GRG-85' },
    { key: 'nama', header: 'nama', required: true, example: 'Mi Goreng Spesial 85g' },
    { key: 'kategori', header: 'kategori', required: true, example: 'Mi Instan', note: 'Nama kategori; dibuat otomatis bila belum ada' },
    { key: 'merek', header: 'merek', required: false, example: 'Sedaap Rasa', note: 'Dibuat otomatis bila belum ada' },
    { key: 'satuan_dasar', header: 'satuan_dasar', required: true, example: 'PCS', note: 'Satuan terkecil; stok disimpan dalam satuan ini' },
    { key: 'satuan_2', header: 'satuan_2', required: false, example: 'PAK' },
    { key: 'faktor_2', header: 'faktor_2', required: false, example: '5', note: 'Isi satuan_2 dalam satuan dasar' },
    { key: 'satuan_3', header: 'satuan_3', required: false, example: 'DUS' },
    { key: 'faktor_3', header: 'faktor_3', required: false, example: '40' },
    { key: 'barcode_dasar', header: 'barcode_dasar', required: false, example: '8991000000017' },
    { key: 'barcode_2', header: 'barcode_2', required: false, example: '' },
    { key: 'barcode_3', header: 'barcode_3', required: false, example: '8991000000024' },
    { key: 'satuan_beli', header: 'satuan_beli', required: false, example: 'DUS', note: 'Kosong = satuan terbesar' },
    { key: 'satuan_jual', header: 'satuan_jual', required: false, example: 'PCS', note: 'Kosong = satuan dasar' },
    { key: 'lacak_batch', header: 'lacak_batch', required: false, example: 'ya', note: 'ya untuk makanan/minuman ber-ED' },
    { key: 'aktif', header: 'aktif', required: false, example: 'ya', note: 'kosong = ya' },
  ];

  constructor(
    private readonly registry: DataHubRegistry,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  private parseRow(r: RawRow): { parsed: Parsed | null; errors: string[]; key: string } {
    const v = r.values;
    const c = new CellErrors();
    const code = productCodeSchema.safeParse(v.kode ?? '');
    if (!code.success) c.errors.push(`kode: ${code.error.issues[0]?.message}`);
    const name = c.require(v.nama, 'nama');
    if (name && name.length < 2) c.errors.push('nama: minimal 2 karakter');
    const category = c.require(v.kategori, 'kategori');
    const base = uomCodeSchema.safeParse(v.satuan_dasar ?? '');
    if (!base.success) c.errors.push(`satuan_dasar: ${base.error.issues[0]?.message}`);
    const extra: Parsed['extra'] = [];
    for (const n of [2, 3]) {
      const u = (v[`satuan_${n}`] ?? '').trim();
      const f = (v[`faktor_${n}`] ?? '').trim();
      if (!u && !f) continue;
      const uc = uomCodeSchema.safeParse(u);
      if (!uc.success) {
        c.errors.push(`satuan_${n}: ${uc.error.issues[0]?.message}`);
        continue;
      }
      const factor = c.take(parseDecimal(f, `faktor_${n}`, 4, { required: true }));
      if (factor && !Quantity.of(factor).greaterThan(1)) c.errors.push(`faktor_${n}: harus lebih dari 1`);
      else if (factor) extra.push({ uomCode: uc.data, factor });
    }
    const units = [base.success ? base.data : '', ...extra.map((e) => e.uomCode)];
    const barcodes: Parsed['barcodes'] = [];
    (['barcode_dasar', 'barcode_2', 'barcode_3'] as const).forEach((col, i) => {
      const raw = (v[col] ?? '').trim();
      if (!raw) return;
      const b = barcodeSchema.safeParse(raw);
      if (!b.success) return c.errors.push(`${col}: ${b.error.issues[0]?.message}`);
      const uomCode = i === 0 ? units[0]! : (v[`satuan_${i + 1}`] ?? '').trim().toUpperCase();
      if (!uomCode) return c.errors.push(`${col}: isi satuan_${i + 1} dulu`);
      barcodes.push({ code: b.data, uomCode });
    });
    const largest = extra.length ? [...extra].sort((a, b) => Quantity.of(b.factor).raw.comparedTo(Quantity.of(a.factor).raw))[0]!.uomCode : units[0]!;
    const purchaseUom = (v.satuan_beli ?? '').trim().toUpperCase() || largest;
    const salesUom = (v.satuan_jual ?? '').trim().toUpperCase() || units[0]!;
    for (const [col, u] of [['satuan_beli', purchaseUom], ['satuan_jual', salesUom]] as const) {
      if (u && !units.includes(u)) c.errors.push(`${col}: ${u} bukan salah satu satuan produk ini`);
    }
    const trackBatch = c.take(parseBool(v.lacak_batch, 'lacak_batch')) ?? false;
    const isActive = c.take(parseBool(v.aktif, 'aktif', true)) ?? true;
    const key = code.success ? code.data : (v.kode ?? '').trim().toUpperCase();
    if (c.errors.length) return { parsed: null, errors: c.errors, key };
    return {
      parsed: {
        code: code.data!,
        name,
        category,
        brand: (v.merek ?? '').trim() || null,
        baseUom: base.data!,
        extra,
        barcodes,
        purchaseUom,
        salesUom,
        trackBatch,
        isActive,
      },
      errors: [],
      key,
    };
  }

  private uomSet(p: Parsed): Uom[] {
    return [
      { uomCode: p.baseUom, factorToBase: '1', isBase: true, isPurchaseDefault: p.purchaseUom === p.baseUom, isSalesDefault: p.salesUom === p.baseUom },
      ...p.extra.map((e) => ({ uomCode: e.uomCode, factorToBase: e.factor, isBase: false, isPurchaseDefault: p.purchaseUom === e.uomCode, isSalesDefault: p.salesUom === e.uomCode })),
    ];
  }

  private async context(tx: Tx | PrismaService, actor: Actor, codes: string[]) {
    const products = await tx.product.findMany({
      where: { companyId: actor.companyId, code: { in: codes } },
      include: { category: true, brand: true, uoms: true, barcodes: true },
    });
    const categories = await tx.category.findMany({ where: { companyId: actor.companyId } });
    const brands = await tx.brand.findMany({ where: { companyId: actor.companyId } });
    return {
      products: new Map(products.map((p) => [p.code, p])),
      categoryByName: new Map(categories.map((x) => [x.name.toLowerCase(), x])),
      brandByName: new Map(brands.map((x) => [x.name.toLowerCase(), x])),
    };
  }

  async plan(tx: Tx, actor: Actor, rows: RawRow[]): Promise<PlannedRow[]> {
    const parsed = rows.map((r) => ({ row: r, ...this.parseRow(r) }));
    const ctx = await this.context(tx, actor, parsed.flatMap((p) => (p.parsed ? [p.parsed.code] : [])));
    const allBarcodes = parsed.flatMap((p) => p.parsed?.barcodes.map((b) => b.code) ?? []);
    const taken = allBarcodes.length
      ? new Map((await tx.barcode.findMany({ where: { companyId: actor.companyId, code: { in: allBarcodes } }, select: { code: true, productId: true } })).map((b) => [b.code, b.productId]))
      : new Map<string, string>();
    const barcodeInFile = new Map<string, string>();

    const plan = parsed.map(({ row, parsed: p, errors, key }): PlannedRow => {
      if (!p) return { rowNo: row.rowNo, key, action: 'ERROR', errors };
      const errs: string[] = [];
      const current = ctx.products.get(p.code);
      for (const b of p.barcodes) {
        const owner = taken.get(b.code);
        if (owner && owner !== current?.id) errs.push(`Barcode ${b.code} sudah dipakai produk lain`);
        const other = barcodeInFile.get(b.code);
        if (other && other !== p.code) errs.push(`Barcode ${b.code} juga dipakai ${other} di file ini`);
        barcodeInFile.set(b.code, p.code);
      }
      if (current && current.baseUom !== p.baseUom) errs.push(`satuan_dasar tidak bisa diubah (${current.baseUom} → ${p.baseUom}), CORE-R02`);
      try {
        validateUoms(p.baseUom, this.uomSet(p));
      } catch (e) {
        errs.push((e as Error).message);
      }
      if (errs.length) return { rowNo: row.rowNo, key, action: 'ERROR', errors: errs };
      if (!current) return { rowNo: row.rowNo, key, action: 'CREATE', errors: [] };

      const changes: Record<string, { from: unknown; to: unknown }> = {};
      const cmp = (k: string, from: unknown, to: unknown) => {
        if (JSON.stringify(from) !== JSON.stringify(to)) changes[k] = { from, to };
      };
      cmp('nama', current.name, p.name);
      cmp('kategori', current.category.name, ctx.categoryByName.get(p.category.toLowerCase())?.name ?? p.category);
      cmp('merek', current.brand?.name ?? null, p.brand ? (ctx.brandByName.get(p.brand.toLowerCase())?.name ?? p.brand) : null);
      cmp('lacak_batch', current.trackBatch, p.trackBatch);
      cmp('aktif', current.isActive, p.isActive);
      for (const e of p.extra) {
        const u = current.uoms.find((x) => x.uomCode === e.uomCode);
        if (!u || !Quantity.of(u.factorToBase.toString()).equals(e.factor)) cmp(`faktor ${e.uomCode}`, u ? u.factorToBase.toString() : null, e.factor);
      }
      for (const b of p.barcodes) if (!current.barcodes.some((x) => x.code === b.code)) cmp(`barcode ${b.code}`, null, b.uomCode);
      const defP = current.uoms.find((u) => u.isPurchaseDefault)?.uomCode;
      const defS = current.uoms.find((u) => u.isSalesDefault)?.uomCode;
      cmp('satuan_beli', defP, p.purchaseUom);
      cmp('satuan_jual', defS, p.salesUom);
      return Object.keys(changes).length ? { rowNo: row.rowNo, key, action: 'UPDATE', errors: [], changes } : { rowNo: row.rowNo, key, action: 'UNCHANGED', errors: [] };
    });
    return markDuplicates(plan);
  }

  async apply(tx: Tx, actor: Actor, rows: RawRow[], plan: PlannedRow[]) {
    const todo = new Set(plan.filter((p) => p.action === 'CREATE' || p.action === 'UPDATE').map((p) => p.rowNo));
    const parsed = rows.filter((r) => todo.has(r.rowNo)).map((r) => this.parseRow(r).parsed!).filter(Boolean);
    const ctx = await this.context(tx, actor, parsed.map((p) => p.code));
    const created = { categories: 0, brands: 0 };

    const ensure = async (kind: 'category' | 'brand', name: string) => {
      const map = kind === 'category' ? ctx.categoryByName : ctx.brandByName;
      const hit = map.get(name.toLowerCase());
      if (hit) return hit.id;
      const used = new Set([...map.values()].map((x) => x.code));
      let code = normCode(name);
      for (let i = 2; used.has(code); i++) code = `${normCode(name).slice(0, 28)}-${i}`;
      const row = { id: uuidv7(), companyId: actor.companyId, code, name: name.trim(), isActive: true, createdAt: new Date() };
      if (kind === 'category') await tx.category.create({ data: { id: row.id, companyId: row.companyId, code, name: row.name } });
      else await tx.brand.create({ data: { id: row.id, companyId: row.companyId, code, name: row.name } });
      map.set(name.toLowerCase(), row);
      created[kind === 'category' ? 'categories' : 'brands']++;
      return row.id;
    };

    for (const p of parsed) {
      const categoryId = await ensure('category', p.category);
      const brandId = p.brand ? await ensure('brand', p.brand) : null;
      let productId = ctx.products.get(p.code)?.id;
      if (!productId) {
        productId = uuidv7();
        await tx.product.create({
          data: { id: productId, companyId: actor.companyId, code: p.code, name: p.name, categoryId, brandId, baseUom: p.baseUom, trackBatch: p.trackBatch, isActive: p.isActive, createdBy: actor.userId, updatedBy: actor.userId },
        });
      } else {
        await tx.product.update({
          where: { id: productId },
          data: { name: p.name, categoryId, brandId, trackBatch: p.trackBatch, isActive: p.isActive, version: { increment: 1 }, updatedAt: new Date(), updatedBy: actor.userId },
        });
      }
      // Merge units: keep existing ones not in the file, then validate the whole set.
      const existing = await tx.productUom.findMany({ where: { productId } });
      const merged = new Map<string, Uom>(
        existing.map((u) => [u.uomCode, { uomCode: u.uomCode, factorToBase: u.factorToBase.toString(), isBase: u.isBase, isPurchaseDefault: false, isSalesDefault: false }]),
      );
      for (const u of this.uomSet(p)) merged.set(u.uomCode, u);
      const uoms = validateUoms(p.baseUom, [...merged.values()].map((u) => ({ ...u, isPurchaseDefault: u.uomCode === p.purchaseUom, isSalesDefault: u.uomCode === p.salesUom })));
      for (const u of uoms) {
        await tx.productUom.upsert({
          where: { productId_uomCode: { productId, uomCode: u.uomCode } },
          create: { id: uuidv7(), productId, ...u, factorToBase: new Prisma.Decimal(u.factorToBase) },
          update: { factorToBase: new Prisma.Decimal(u.factorToBase), isPurchaseDefault: u.isPurchaseDefault, isSalesDefault: u.isSalesDefault },
        });
      }
      for (const b of p.barcodes) {
        await tx.barcode.upsert({
          where: { companyId_code: { companyId: actor.companyId, code: b.code } },
          create: { id: uuidv7(), companyId: actor.companyId, productId, uomCode: b.uomCode, code: b.code },
          update: { uomCode: b.uomCode },
        });
      }
    }
    const notes = [];
    if (created.categories) notes.push(`${created.categories} kategori baru dibuat`);
    if (created.brands) notes.push(`${created.brands} merek baru dibuat`);
    return { notes };
  }

  async exportRows(actor: Actor) {
    const rows = await this.prisma.product.findMany({
      where: { companyId: actor.companyId },
      include: { category: true, brand: true, uoms: { orderBy: { factorToBase: 'asc' } }, barcodes: true },
      orderBy: { code: 'asc' },
    });
    return rows.map((p) => {
      const extra = p.uoms.filter((u) => !u.isBase).slice(0, 2);
      const bc = (uom: string | undefined) => (uom ? (p.barcodes.find((b) => b.uomCode === uom)?.code ?? '') : '');
      return {
        kode: p.code,
        nama: p.name,
        kategori: p.category.name,
        merek: p.brand?.name ?? '',
        satuan_dasar: p.baseUom,
        satuan_2: extra[0]?.uomCode ?? '',
        faktor_2: extra[0] ? Quantity.of(extra[0].factorToBase.toString()).raw.toString() : '',
        satuan_3: extra[1]?.uomCode ?? '',
        faktor_3: extra[1] ? Quantity.of(extra[1].factorToBase.toString()).raw.toString() : '',
        barcode_dasar: bc(p.baseUom),
        barcode_2: bc(extra[0]?.uomCode),
        barcode_3: bc(extra[1]?.uomCode),
        satuan_beli: p.uoms.find((u) => u.isPurchaseDefault)?.uomCode ?? '',
        satuan_jual: p.uoms.find((u) => u.isSalesDefault)?.uomCode ?? '',
        lacak_batch: p.trackBatch ? 'ya' : 'tidak',
        aktif: p.isActive ? 'ya' : 'tidak',
      };
    });
  }
}
