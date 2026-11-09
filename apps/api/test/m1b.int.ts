import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import ExcelJS from 'exceljs';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let seeded: Awaited<ReturnType<typeof createTestApp>>['seeded'];
type Agent = Awaited<ReturnType<typeof loginAs>>;
let admin: Agent;
let lists: Record<string, string>;
let categoryId: string;

const RUN = Date.now().toString(36).toUpperCase().slice(-6);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const tomorrow = addDays(today, 1);
const yesterday = addDays(today, -1);

const post = (a: Agent, url: string, body?: object) => a.agent.post(url).set('x-csrf-token', a.csrf).send(body ?? {});
const put = (a: Agent, url: string, body: object) => a.agent.put(url).set('x-csrf-token', a.csrf).send(body);
const del = (a: Agent, url: string) => a.agent.delete(url).set('x-csrf-token', a.csrf);

async function xlsx(headers: string[], rows: string[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('data');
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const upload = (a: Agent, entity: string, buf: Buffer, name: string) =>
  a.agent.post('/api/v1/data-hub/imports').set('x-csrf-token', a.csrf).field('entity', entity).attach('file', buf, name);

beforeAll(async () => {
  ({ app, prisma, seeded } = await createTestApp());
  admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
  const res = await admin.agent.get('/api/v1/pricing/lists').expect(200);
  lists = Object.fromEntries((res.body as { code: string; id: string }[]).map((l) => [l.code, l.id]));
  categoryId = (await prisma.category.findFirstOrThrow({ where: { code: 'UMUM' } })).id;
});
afterAll(async () => {
  await app?.close();
});

async function newProduct(code: string, extra: object = {}) {
  const res = await post(admin, '/api/v1/products', { code, name: `Produk ${code}`, categoryId, baseUom: 'PCS', retailPrice: '3500', ...extra }).expect(201);
  return res.body as { id: string; version: number };
}

describe('katalog, satuan & barcode (B1–B3)', () => {
  it('kategori & merek dengan kode unik', async () => {
    await post(admin, '/api/v1/catalog/categories', { code: `kat-${RUN}`, name: `Kategori ${RUN}` }).expect(201);
    await post(admin, '/api/v1/catalog/categories', { code: `KAT-${RUN}`, name: 'Ganda' }).expect(409);
    const brand = await post(admin, '/api/v1/catalog/brands', { code: `mrk-${RUN}`, name: `Merek ${RUN}` }).expect(201);
    const list = await admin.agent.get('/api/v1/catalog/brands').expect(200);
    expect((list.body as { id: string }[]).some((b) => b.id === brand.body.id)).toBe(true);
  });

  it('satuan bertingkat, barcode per satuan, aturan satuan dasar (CORE-R17/R18)', async () => {
    const p = await newProduct(`UOM-${RUN}`, { barcode: `89910${RUN}1` });
    const withDus = await put(admin, `/api/v1/products/${p.id}/uoms`, { uomCode: 'DUS', factorToBase: '40', isPurchaseDefault: true }).expect(200);
    expect(withDus.body.uoms.map((u: { uomCode: string; isPurchaseDefault: boolean }) => `${u.uomCode}:${u.isPurchaseDefault}`)).toEqual(['PCS:false', 'DUS:true']);
    await put(admin, `/api/v1/products/${p.id}/uoms`, { uomCode: 'PCS', factorToBase: '2' }).expect(422);
    await post(admin, `/api/v1/products/${p.id}/barcodes`, { code: `89910${RUN}2`, uomCode: 'DUS' }).expect(201);
    const dup = await post(admin, `/api/v1/products/${p.id}/barcodes`, { code: `89910${RUN}1`, uomCode: 'DUS' }).expect(409);
    expect(dup.body.code).toBe('CORE_DUPLICATE_BARCODE');
    await post(admin, `/api/v1/products/${p.id}/barcodes`, { code: `X${RUN}`, uomCode: 'KRT' }).expect(404);
    await del(admin, `/api/v1/products/${p.id}/uoms/DUS`).expect(409); // still used by a barcode
    await del(admin, `/api/v1/products/${p.id}/uoms/PCS`).expect(422); // base unit
    const search = await admin.agent.get('/api/v1/products').query({ q: `89910${RUN}2` }).expect(200);
    expect(search.body.data.map((x: { id: string }) => x.id)).toContain(p.id);
  });
});

describe('harga bertanggal berlaku (B6/B7, CORE-R20/R21)', () => {
  it('harga terjadwal belum berlaku; cabang mengalahkan umum; tingkat qty; riwayat tidak bisa diubah', async () => {
    const p = await newProduct(`PRC-${RUN}`);
    await put(admin, `/api/v1/products/${p.id}/uoms`, { uomCode: 'DUS', factorToBase: '40' }).expect(200);
    const base = { priceListId: lists['GROSIR-1'], productId: p.id, uomCode: 'DUS' };
    await put(admin, '/api/v1/pricing/prices', { ...base, price: '112000', validFrom: today }).expect(200);
    await put(admin, '/api/v1/pricing/prices', { ...base, price: '115000', validFrom: tomorrow }).expect(200);
    await put(admin, '/api/v1/pricing/prices', { ...base, price: '110000', minQty: '10', validFrom: today }).expect(200);
    await put(admin, '/api/v1/pricing/prices', { ...base, branchId: seeded.branchByCode['TK-BKS'], price: '113000', validFrom: today }).expect(200);

    const resolve = (q: object) => admin.agent.get('/api/v1/pricing/resolve').query({ ...base, ...q }).expect(200);
    expect((await resolve({ qty: '1' })).body.price).toBe('112000.00');
    expect((await resolve({ qty: '1', date: tomorrow })).body.price).toBe('115000.00');
    expect((await resolve({ qty: '12' })).body.price).toBe('110000.00');
    expect((await resolve({ qty: '12', branchId: seeded.branchByCode['TK-BKS'] })).body).toMatchObject({ price: '113000.00', branchSpecific: true });

    const past = await put(admin, '/api/v1/pricing/prices', { ...base, price: '1', validFrom: yesterday }).expect(422);
    expect(past.body.code).toBe('CORE_PRICE_HISTORY_IMMUTABLE');

    const rows = await admin.agent.get('/api/v1/pricing/prices').query({ priceListId: lists['GROSIR-1'], q: `PRC-${RUN}` }).expect(200);
    const all = rows.body.data.find((r: { branch: unknown; minQty: string }) => r.branch === null && Number(r.minQty) === 1);
    expect(all).toMatchObject({ current: { price: '112000.00' }, next: { price: '115000.00', validFrom: tomorrow } });
    await del(admin, `/api/v1/pricing/prices/${all.next.id}`).expect(204);
    const product = await admin.agent.get(`/api/v1/products/${p.id}`).expect(200);
    expect(product.body.retailPrice).toBe('3500.00');
  });
});

describe('mitra & alamat (B4/B5, CORE-R19)', () => {
  it('pelanggan dengan profil dan banyak alamat; tepat satu alamat utama', async () => {
    const created = await post(admin, '/api/v1/partners', {
      code: `plg-${RUN}`,
      name: 'Warung Bu Sri',
      isCustomer: true,
      customer: { customerClass: 'WARUNG', priceListId: lists['GROSIR-1'], creditLimit: '5000000', paymentTermDays: 14 },
    }).expect(201);
    expect(created.body.customer).toMatchObject({ customerClass: 'WARUNG', priceList: { code: 'GROSIR-1' }, creditLimit: '5000000.00' });
    const id = created.body.id;
    await post(admin, `/api/v1/partners/${id}/addresses`, { label: 'Toko', address: 'Jl. Raya Bekasi 10' }).expect(201);
    const two = await post(admin, `/api/v1/partners/${id}/addresses`, { label: 'Gudang', address: 'Jl. Industri 5', isPrimary: true }).expect(201);
    expect(two.body.addresses.filter((a: { isPrimary: boolean }) => a.isPrimary).map((a: { label: string }) => a.label)).toEqual(['Gudang']);
    await post(admin, `/api/v1/partners/${id}/addresses`, { label: 'gudang', address: 'Ganda 123' }).expect(201); // different case = different label? no: unique is exact
    await post(admin, '/api/v1/partners', { code: `x-${RUN}`, name: 'Tanpa peran' }).expect(400);
  });
});

describe('Data Hub (B8, CORE-R22/R23)', () => {
  const headers = ['kode', 'nama', 'kategori', 'merek', 'satuan_dasar', 'satuan_2', 'faktor_2', 'satuan_3', 'faktor_3', 'barcode_dasar', 'barcode_2', 'barcode_3', 'lacak_batch'];
  const row = (n: number, over: Partial<Record<string, string>> = {}) => {
    const r: Record<string, string> = {
      kode: `IMP-${RUN}-${n}`,
      nama: `Minyak Goreng ${n}L`,
      kategori: `Sembako ${RUN}`,
      merek: `Bimoli ${RUN}`,
      satuan_dasar: 'PCS',
      satuan_2: '',
      faktor_2: '',
      satuan_3: 'DUS',
      faktor_3: '12',
      barcode_dasar: `0089${RUN}${n}`,
      barcode_2: '',
      barcode_3: '',
      lacak_batch: 'ya',
      ...over,
    };
    return headers.map((h) => r[h] ?? '');
  };

  it('template bisa diunduh sebagai Excel', async () => {
    const res = await admin.agent.get('/api/v1/data-hub/templates/products').buffer(true).expect(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
  });

  it('error → simpan terkunci; diperbaiki → semua masuk; impor ulang → tidak berubah', async () => {
    const bad = await upload(admin, 'products', await xlsx(headers, [row(1), row(2, { faktor_3: '1' }), row(3)]), 'produk.xlsx').expect(201);
    expect(bad.body.summary).toMatchObject({ total: 3, create: 2, error: 1 });
    expect(bad.body.canCommit).toBe(false);
    expect(bad.body.rows.find((r: { rowNo: number }) => r.rowNo === 3).errors[0]).toMatch(/faktor_3/);
    const refused = await post(admin, `/api/v1/data-hub/imports/${bad.body.jobId}/commit`).expect(422);
    expect(refused.body.code).toBe('CORE_IMPORT_HAS_ERRORS');

    const good = await upload(admin, 'products', await xlsx(headers, [row(1), row(2), row(3)]), 'produk.xlsx').expect(201);
    expect(good.body).toMatchObject({ canCommit: true, summary: { create: 3, error: 0 } });
    const done = await post(admin, `/api/v1/data-hub/imports/${good.body.jobId}/commit`).expect(200);
    expect(done.body.summary.notes).toEqual(expect.arrayContaining([expect.stringMatching(/1 kategori baru/), expect.stringMatching(/1 merek baru/)]));
    const p = await prisma.product.findFirstOrThrow({ where: { code: `IMP-${RUN}-1` }, include: { uoms: true, barcodes: true } });
    expect(p.uoms.map((u) => u.uomCode).sort()).toEqual(['DUS', 'PCS']);
    expect(p.barcodes[0]!.code).toBe(`0089${RUN}1`); // leading zeros kept
    await post(admin, `/api/v1/data-hub/imports/${good.body.jobId}/commit`).expect(409);

    const again = await upload(admin, 'products', await xlsx(headers, [row(1), row(2), row(3)]), 'produk.xlsx').expect(201);
    expect(again.body).toMatchObject({ canCommit: false, summary: { unchanged: 3 } });

    const audit = await prisma.auditLog.findFirst({ where: { action: 'IMPORT', entityId: good.body.jobId } });
    expect(audit).not.toBeNull();
  });

  it('kode ganda dalam file = error (CORE-R23); format salah ditolak', async () => {
    const dup = await upload(admin, 'products', await xlsx(headers, [row(9), row(9)]), 'dup.xlsx').expect(201);
    expect(dup.body.summary.error).toBe(1);
    await upload(admin, 'products', Buffer.from('hello'), 'x.txt').expect(422);
    await upload(admin, 'products', await xlsx(['nama'], [['A']]), 'nohdr.xlsx').expect(422);
  });

  it('pratinjau basi ditolak bila data berubah sebelum simpan', async () => {
    const prev = await upload(admin, 'products', await xlsx(headers, [row(7)]), 'p.xlsx').expect(201);
    expect(prev.body.summary.create).toBe(1);
    await newProduct(`IMP-${RUN}-7`); // someone creates it meanwhile
    const stale = await post(admin, `/api/v1/data-hub/imports/${prev.body.jobId}/commit`).expect(409);
    expect(stale.body.code).toBe('CORE_IMPORT_STALE_CONFLICT');
  });

  it('harga lewat CSV (;) dan harga lama ditolak', async () => {
    const csv = [
      'daftar_harga;kode_produk;satuan;cabang;min_qty;harga;berlaku_mulai',
      `GROSIR-2;IMP-${RUN}-1;DUS;;1;"185.000";${today}`,
      `GROSIR-2;IMP-${RUN}-1;DUS;TK-CBT;1;184000;${tomorrow}`,
      `RETAIL;IMP-${RUN}-1;PCS;;1;16500;${yesterday}`,
    ].join('\r\n');
    const prev = await upload(admin, 'prices', Buffer.from(`﻿${csv}`), 'harga.csv').expect(201);
    expect(prev.body.summary).toMatchObject({ create: 2, error: 1 });
    const fixed = await upload(admin, 'prices', Buffer.from(csv.split('\r\n').slice(0, 3).join('\r\n')), 'harga.csv').expect(201);
    await post(admin, `/api/v1/data-hub/imports/${fixed.body.jobId}/commit`).expect(200);
    const p = await prisma.product.findFirstOrThrow({ where: { code: `IMP-${RUN}-1` } });
    const r = await admin.agent.get('/api/v1/pricing/resolve').query({ priceListId: lists['GROSIR-2'], productId: p.id, uomCode: 'DUS' }).expect(200);
    expect(r.body.price).toBe('185000.00');
  });

  it('ekspor → impor ulang tanpa perubahan (round-trip)', async () => {
    const exp = await admin.agent.get('/api/v1/data-hub/exports/partners').buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    const back = await upload(admin, 'partners', exp.body as Buffer, 'mitra.xlsx').expect(201);
    expect(back.body.summary.error).toBe(0);
    expect(back.body.summary.create + back.body.summary.update).toBe(0);
  });

  it('pengguna tanpa izin tidak bisa impor (403)', async () => {
    const name = `kasir${RUN.toLowerCase()}`;
    await post(admin, '/api/v1/users', { username: name, fullName: 'Kasir', password: 'Rahasia-Uji-12345', roleIds: [seeded.roleIds.CASHIER] }).expect(201);
    const kasir = await loginAs(app, name, 'Rahasia-Uji-12345');
    await upload(kasir, 'products', await xlsx(headers, [row(1)]), 'x.xlsx').expect(403);
    await kasir.agent.get('/api/v1/data-hub/exports/prices').expect(403);
  });
});
