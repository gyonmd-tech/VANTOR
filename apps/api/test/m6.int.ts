import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { uuidv7 } from '@vantor/domain-kit';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import type { Actor } from '../src/platform/auth/actor.js';
import { OutboxService } from '../src/platform/outbox/outbox.service.js';
import { InventoryFacade } from '../src/modules/inventory/public/inventory.facade.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let seeded: Awaited<ReturnType<typeof createTestApp>>['seeded'];
type Agent = Awaited<ReturnType<typeof loginAs>> & { id: string };
let admin: Agent;
let dsp: Agent; // dispatcher
let gh: Agent; // warehouse head (picking)
let sa: Agent; // sales admin (SO, DO)
let mgr: Agent; // sales manager (returns)
let fs: Agent; // finance staff (settlement)
let ops: Agent; // operations manager (expense & PO approval)
let pur: Agent; // purchasing staff
let drv1: Agent;
let drv2: Agent;

const RUN = Date.now().toString(36).toUpperCase().slice(-6);
const PW = 'Rahasia-Uji-12345';
const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const plusDays = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const post = (a: Agent, url: string, body?: object) => a.agent.post(url).set('x-csrf-token', a.csrf).send(body ?? {});
const ids = { branch: '', store: '', ho: '', wh: '', whStore: '', stg: '', a01: '', a02: '', bat: '', credit: '', cod: '', supplier: '', kas: '', vehicle: '', emp1: '', emp2: '', helper: '' };
const flush = async () => {
  while ((await app.get(OutboxService).processBatch()) > 0) {
    /* drain */
  }
};
const adminActor = (): Actor => ({ userId: seeded.adminId, companyId: seeded.companyId, username: 'admin', fullName: 'Admin', roles: ['ADMIN'], roleIds: [], permissions: new Set(), branchIds: [], sessionId: '', requestId: uuidv7(), ip: null });
const balance = async (loc: string) => {
  const rows = await prisma.stockBalance.findMany({ where: { productId: ids.bat, locationId: loc } });
  return { onHand: rows.reduce((s, r) => s + Number(r.qtyOnHand), 0), reserved: rows.reduce((s, r) => s + Number(r.qtyReserved), 0) };
};
async function makeUser(username: string, role: string): Promise<Agent> {
  const r = await post(admin, '/api/v1/users', { username, fullName: `Uji ${username}`, password: PW, roleIds: [seeded.roleIds[role]!], branchIds: [ids.branch, ids.ho] }).expect(201);
  return { ...(await loginAs(app, username, PW)), id: r.body.id as string };
}
async function decide(docType: string, docId: string, by: Agent, decision: 'APPROVE' | 'REJECT' = 'APPROVE') {
  const req = await prisma.approvalRequest.findFirstOrThrow({ where: { docType, docId, status: 'PENDING' } });
  await post(by, `/api/v1/approvals/${req.id}/decide`, { decision, note: 'uji' }).expect(200);
  await flush();
}
/** A confirmed SO + a DRAFT delivery for the whole qty. */
async function order(customerId: string, dus: string) {
  const c = await post(sa, '/api/v1/sales/orders', { customerId, warehouseId: ids.wh, orderDate: today, lines: [{ productId: ids.bat, uomCode: 'DUS', qty: dus }] }).expect(201);
  const s = await post(sa, `/api/v1/sales/orders/${c.body.id}/submit`, { version: c.body.version }).expect(200);
  expect(s.body.status).toBe('CONFIRMED');
  const d = await post(sa, '/api/v1/sales/deliveries', { orderId: c.body.id, deliveryDate: today, lines: [{ orderLineId: s.body.lines[0].id, qty: dus }] }).expect(201);
  return { soId: c.body.id as string, doId: d.body.id as string, lineId: d.body.lines[0].id as string };
}
const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]).toString('base64')}`;
const PNG = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0]).toString('base64')}`;
type Stop = { id: string; kind: string; docId: string; status: string; invoice: { id: string; total: string } | null; cod: boolean; attachments: { id: string; kind: string }[] };
type Trip = { id: string; version: number; status: string; stops: Stop[]; load: { cartons: string; overCartons: boolean }; cash: { expectedDeposit: string; cashCollected: string; expensePending: string }; collections: { isCod: boolean; amount: string; method: string }[]; expenses: { id: string; status: string }[]; settlement: { difference: string; docNo: string } | null };

beforeAll(async () => {
  ({ app, prisma, seeded } = await createTestApp());
  const a0 = await loginAs(app, 'admin', ADMIN_PASSWORD);
  admin = { ...a0, id: seeded.adminId };
  ids.ho = seeded.branchByCode['HO']!;
  ids.branch = (await post(admin, '/api/v1/branches', { code: `DA${RUN}`, name: 'DC Uji Distribusi', kind: 'WAREHOUSE' }).expect(201)).body.id;
  ids.store = (await post(admin, '/api/v1/branches', { code: `DT${RUN}`, name: 'Toko Uji Distribusi', kind: 'STORE', address: 'Jl. Uji No. 1' }).expect(201)).body.id;
  admin = { ...(await loginAs(app, 'admin', ADMIN_PASSWORD)), id: seeded.adminId };
  ids.wh = (await post(admin, '/api/v1/warehouses', { branchId: ids.branch, code: `WD${RUN}`, name: 'Gudang Uji Distribusi' }).expect(201)).body.id;
  ids.whStore = (await post(admin, '/api/v1/warehouses', { branchId: ids.store, code: `WT${RUN}`, name: 'Gudang Toko Uji' }).expect(201)).body.id;
  for (const [code, type, key] of [['STG', 'STAGING', 'stg'], ['A-01', 'STORAGE', 'a01'], ['A-02', 'STORAGE', 'a02'], ['KRT', 'QUARANTINE', '']] as const) {
    const r = await post(admin, `/api/v1/warehouses/${ids.wh}/locations`, { code, name: code, type }).expect(201);
    if (key) ids[key] = r.body.id;
  }
  await post(admin, `/api/v1/warehouses/${ids.whStore}/locations`, { code: 'RAK', name: 'Rak', type: 'DISPLAY' }).expect(201);
  const categoryId = (await prisma.category.findFirstOrThrow({ where: { code: 'UMUM' } })).id;
  ids.bat = (await post(admin, '/api/v1/products', { code: `DB-${RUN}`, name: 'Kopi Sachet Uji', categoryId, baseUom: 'PCS', trackBatch: true }).expect(201)).body.id;
  await prisma.productUom.create({ data: { id: uuidv7(), productId: ids.bat, uomCode: 'DUS', factorToBase: 12 } });
  await prisma.product.update({ where: { id: ids.bat }, data: { weightKg: '0.5' } });
  // 20 DUS of batch B1 on A-01 (ED nearer → FEFO first), 20 DUS of B2 and an expired batch on A-02; Rp 3.000/PCS.
  const receive = (locationId: string, batchNo: string, qty: string, ed: string) =>
    prisma.tx((tx) => app.get(InventoryFacade).receive(tx, adminActor(), { warehouseId: ids.wh, locationId, movementType: 'OPENING', sourceType: 'TEST', sourceId: uuidv7(), sourceNo: `OPEN-${RUN}`, lines: [{ productId: ids.bat, qtyBase: qty, unitCost: '3000', batchNo, expiryDate: ed }] }));
  await receive(ids.a01, `B1${RUN}`, '240', plusDays(200));
  await receive(ids.a02, `B2${RUN}`, '240', plusDays(300));
  await receive(ids.a02, `B0${RUN}`, '240', plusDays(-1));
  const g2 = (await prisma.priceList.findFirstOrThrow({ where: { code: 'GROSIR-2' } })).id;
  await admin.agent.put('/api/v1/pricing/prices').set('x-csrf-token', admin.csrf).send({ priceListId: g2, productId: ids.bat, uomCode: 'DUS', minQty: '1', price: '50000', validFrom: today }).expect(200);

  dsp = await makeUser(`dsp.${RUN}`.toLowerCase(), 'DISPATCHER');
  gh = await makeUser(`dgh.${RUN}`.toLowerCase(), 'WAREHOUSE_HEAD');
  sa = await makeUser(`dsa.${RUN}`.toLowerCase(), 'SALES_ADMIN');
  mgr = await makeUser(`dmg.${RUN}`.toLowerCase(), 'SALES_MANAGER');
  fs = await makeUser(`dfs.${RUN}`.toLowerCase(), 'FINANCE_STAFF');
  ops = await makeUser(`dop.${RUN}`.toLowerCase(), 'OPS_MANAGER');
  pur = await makeUser(`dpu.${RUN}`.toLowerCase(), 'PURCHASING_STAFF');
  drv1 = await makeUser(`dr1.${RUN}`.toLowerCase(), 'DRIVER');
  drv2 = await makeUser(`dr2.${RUN}`.toLowerCase(), 'DRIVER');
  // Give the test's operations manager the store too (he receives nothing, but approves across branches).
  await prisma.userBranchAccess.createMany({ data: [{ userId: gh.id, branchId: ids.store }, { userId: dsp.id, branchId: ids.store }], skipDuplicates: true });

  const customer = async (code: string, name: string, cod: boolean) =>
    (await post(admin, '/api/v1/partners', { code, name, isCustomer: true, isSupplier: false, phone: '0812-0000-1111', customer: { customerClass: 'AGEN', priceListId: g2, creditLimit: cod ? '0' : '100000000', paymentTermDays: 30, cod } }).expect(201)).body.id as string;
  ids.credit = await customer(`DCR-${RUN}`, 'Agen Kredit Uji', false);
  ids.cod = await customer(`DCO-${RUN}`, 'Warung COD Uji', true);
  ids.supplier = (await post(admin, '/api/v1/partners', { code: `DSP-${RUN}`, name: 'Supplier Uji Distribusi', isCustomer: false, isSupplier: true, supplier: { paymentTermDays: 30, leadTimeDays: 3 } }).expect(201)).body.id;
  ids.kas = (await prisma.cashAccount.findFirstOrThrow({ where: { code: 'KAS-HO' } })).id;
  await flush();
}, 240_000);

afterAll(async () => {
  await app?.close();
});

describe('master armada & kru (D1)', () => {
  it('Dispatcher membuat armada, sopir (dengan akun) dan kenek; kode ganda ditolak; kasir tidak boleh', async () => {
    const v = await post(dsp, '/api/v1/vehicles', { code: `V${RUN}`, plateNo: 'b 1234 uji', kind: 'BOX', branchId: ids.branch, capacityCartons: '10', capacityKg: '1000' }).expect(201);
    expect(v.body.plateNo).toBe('B 1234 UJI');
    ids.vehicle = v.body.id;
    await post(dsp, '/api/v1/vehicles', { code: `V${RUN}`, plateNo: 'B 1 X', kind: 'BOX', branchId: ids.branch }).expect(409);
    const users = (await dsp.agent.get('/api/v1/employees/driver-users').expect(200)).body as { id: string }[];
    expect(users.map((u) => u.id)).toEqual(expect.arrayContaining([drv1.id, drv2.id]));
    ids.emp1 = (await post(dsp, '/api/v1/employees', { code: `E1${RUN}`, name: 'Sopir Satu', position: 'DRIVER', branchId: ids.branch, userId: drv1.id, phone: '0813-1' }).expect(201)).body.id;
    ids.emp2 = (await post(dsp, '/api/v1/employees', { code: `E2${RUN}`, name: 'Sopir Dua', position: 'DRIVER', branchId: ids.branch, userId: drv2.id }).expect(201)).body.id;
    const dup = await post(dsp, '/api/v1/employees', { code: `E3${RUN}`, name: 'Sopir Tiga', position: 'DRIVER', branchId: ids.branch, userId: drv1.id }).expect(409);
    expect(dup.body.code).toBe('CORE_DUPLICATE_EMPLOYEE_USER');
    ids.helper = (await post(dsp, '/api/v1/employees', { code: `K1${RUN}`, name: 'Kenek Satu', position: 'HELPER', branchId: ids.branch }).expect(201)).body.id;
    await post(sa, '/api/v1/vehicles', { code: 'X-1', plateNo: 'B 2 X', kind: 'BOX', branchId: ids.branch }).expect(403);
    await drv1.agent.get('/api/v1/vehicles').expect(403);
  });
});

let o1: Awaited<ReturnType<typeof order>>; // credit customer, 10 DUS
let o2: Awaited<ReturnType<typeof order>>; // COD customer, 4 DUS → 3 after "kurang"
let o3: Awaited<ReturnType<typeof order>>; // credit customer, 2 DUS — second trip, not visited
let trfId = '';
let trip: Trip;
let invoice1 = '';

describe('pick list → STAGING (D2, ADR-022)', () => {
  it('SO pelanggan COD tidak dicek limit kredit; DO masuk daftar yang bisa di-pick', async () => {
    o1 = await order(ids.credit, '10');
    o2 = await order(ids.cod, '4'); // limit 0, term 30: a credit customer would need approval
    expect(await balance(ids.a01)).toEqual({ onHand: 240, reserved: 168 });
    const list = (await gh.agent.get('/api/v1/distribution/pickable-deliveries').query({ warehouseId: ids.wh }).expect(200)).body as { id: string }[];
    expect(list.map((d) => d.id)).toEqual(expect.arrayContaining([o1.doId, o2.doId]));
    await sa.agent.get('/api/v1/distribution/pickable-deliveries').query({ warehouseId: ids.wh }).expect(403);
  });

  it('ganti batch (alasan wajib, ED dicek), ambil, kurang → stok & reservasi pindah ke STAGING', async () => {
    const pl = await post(gh, '/api/v1/distribution/pick-lists', { warehouseId: ids.wh, deliveryIds: [o1.doId, o2.doId] }).expect(201);
    expect(pl.body.status).toBe('OPEN');
    expect(pl.body.lines.map((l: { location: { code: string }; qtyBase: string }) => [l.location.code, l.qtyBase])).toEqual([['A-01', '120.0000'], ['A-01', '48.0000']]);
    // DST-R01: a delivery is on one active pick list only.
    await post(gh, '/api/v1/distribution/pick-lists', { warehouseId: ids.wh, deliveryIds: [o1.doId] }).expect(409);
    const url = `/api/v1/distribution/pick-lists/${pl.body.id}/lines`;
    const [l1, l2] = pl.body.lines as { id: string }[];
    const alts = (await gh.agent.get(`${url}/${l1!.id}/alternatives`).expect(200)).body as { locationCode: string; batchNo: string; batchId: string; locationId: string }[];
    expect(alts.map((a) => a.batchNo)).toEqual([`B2${RUN}`]); // the expired batch is not offered
    const b2 = alts[0]!;
    const b0 = await prisma.batch.findFirstOrThrow({ where: { batchNo: `B0${RUN}` } });
    await post(gh, `${url}/${l1!.id}/swap`, { locationId: b2.locationId, batchId: b2.batchId, reason: '' }).expect(400);
    const expired = await post(gh, `${url}/${l1!.id}/swap`, { locationId: ids.a02, batchId: b0.id, reason: 'Coba batch lama' }).expect(422);
    expect(expired.body.code).toBe('DST_SWAP_EXPIRED');
    const sw = await post(gh, `${url}/${l1!.id}/swap`, { locationId: b2.locationId, batchId: b2.batchId, reason: 'Dus B1 penyok' }).expect(200);
    expect(sw.body.lines[0]).toMatchObject({ status: 'PENDING', replaced: true, location: { code: 'A-02' } });
    expect((await balance(ids.a01)).reserved).toBe(48);
    const picked = await post(gh, `${url}/${l1!.id}/pick`).expect(200);
    expect(picked.body.status).toBe('PICKING');
    await post(gh, `${url}/${l1!.id}/pick`).expect(409);
    // Kurang: only 3 of 4 DUS are there → the delivery line shrinks, 12 PCS of reservation are released.
    await post(gh, `${url}/${l2!.id}/short`, { pickedQtyBase: '48', reason: 'x' }).expect(400);
    const all = await post(gh, `${url}/${l2!.id}/short`, { pickedQtyBase: '48', reason: 'Salah hitung' }).expect(422);
    expect(all.body.code).toBe('DST_SHORT_INVALID');
    const done = await post(gh, `${url}/${l2!.id}/short`, { pickedQtyBase: '36', reason: 'Satu dus rusak' }).expect(200);
    expect(done.body.status).toBe('PICKED');
    expect(await balance(ids.stg)).toEqual({ onHand: 156, reserved: 156 });
    expect(await balance(ids.a01)).toEqual({ onHand: 204, reserved: 0 });
    const d2 = (await sa.agent.get(`/api/v1/sales/deliveries/${o2.doId}`).expect(200)).body;
    expect([Number(d2.lines[0].qty), !!d2.pickedAt, d2.inPickList]).toEqual([3, true, true]);
    // No journal for the internal move (same value in and out).
    await flush();
    expect(await prisma.journalEntry.count({ where: { sourceId: pl.body.id } })).toBe(0);
  });

  it('batal pick list: barang STAGING kembali ke rak, DO bisa di-pick lagi', async () => {
    o3 = await order(ids.credit, '2');
    const pl = await post(gh, '/api/v1/distribution/pick-lists', { warehouseId: ids.wh, deliveryIds: [o3.doId] }).expect(201);
    const line = pl.body.lines[0] as { id: string; location: { id: string } };
    await post(gh, `/api/v1/distribution/pick-lists/${pl.body.id}/lines/${line.id}/pick`).expect(200);
    expect((await balance(ids.stg)).onHand).toBe(180);
    const c = await post(gh, `/api/v1/distribution/pick-lists/${pl.body.id}/cancel`).expect(200);
    expect(c.body.status).toBe('CANCELLED');
    expect(await balance(ids.stg)).toEqual({ onHand: 156, reserved: 156 });
    expect((await balance(line.location.id)).reserved).toBe(24);
    const again = (await gh.agent.get('/api/v1/distribution/pickable-deliveries').query({ warehouseId: ids.wh }).expect(200)).body as { id: string }[];
    expect(again.map((d) => d.id)).toContain(o3.doId);
  });
});

describe('trip: rencana & berangkat (D3, D4)', () => {
  it('hanya dokumen siap; muatan > kapasitas = peringatan; DO dalam trip tidak bisa berangkat sendiri', async () => {
    trfId = (await post(gh, '/api/v1/inventory/transfers', { fromWarehouseId: ids.wh, toWarehouseId: ids.whStore, lines: [{ productId: ids.bat, uomCode: 'DUS', qty: '2' }] }).expect(201)).body.id;
    const cand = (await dsp.agent.get('/api/v1/distribution/trip-candidates').query({ warehouseId: ids.wh }).expect(200)).body as { kind: string; docId: string; cod: boolean }[];
    expect(cand.map((c) => `${c.kind}:${c.docId}`).sort()).toEqual([`DELIVERY:${o1.doId}`, `DELIVERY:${o2.doId}`, `TRANSFER:${trfId}`].sort());
    expect(cand.find((c) => c.docId === o2.doId)!.cod).toBe(true);
    const body = { warehouseId: ids.wh, vehicleId: ids.vehicle, driverId: ids.emp1, helperId: ids.helper, tripDate: today, cashAdvance: '300000', advanceAccountId: ids.kas };
    const notReady = await post(dsp, '/api/v1/distribution/trips', { ...body, stops: [{ kind: 'DELIVERY', docId: o3.doId }] }).expect(422);
    expect(notReady.body.code).toBe('DST_STOP_NOT_READY');
    await post(dsp, '/api/v1/distribution/trips', { ...body, advanceAccountId: null, stops: [{ kind: 'DELIVERY', docId: o1.doId }] }).expect(422);
    await post(gh, '/api/v1/distribution/trips', { ...body, stops: [{ kind: 'DELIVERY', docId: o1.doId }] }).expect(403);
    const t = await post(dsp, '/api/v1/distribution/trips', { ...body, stops: [{ kind: 'DELIVERY', docId: o1.doId }, { kind: 'TRANSFER', docId: trfId }, { kind: 'DELIVERY', docId: o2.doId }] }).expect(201);
    trip = t.body;
    expect(trip.status).toBe('PLANNED');
    expect(trip.load).toMatchObject({ cartons: '15.00', overCartons: true }); // 10 + 3 + 2 DUS on a 10-carton box: warning only (DST-R05)
    await post(dsp, '/api/v1/distribution/trips', { ...body, stops: [{ kind: 'DELIVERY', docId: o1.doId }] }).expect(409);
    // Reorder the drops while planned.
    const up = await dsp.agent.put(`/api/v1/distribution/trips/${trip.id}`).query({ version: trip.version }).set('x-csrf-token', dsp.csrf).send({ ...body, stops: [{ kind: 'DELIVERY', docId: o1.doId }, { kind: 'DELIVERY', docId: o2.doId }, { kind: 'TRANSFER', docId: trfId }] }).expect(200);
    trip = up.body;
    expect(trip.stops.map((s) => s.kind)).toEqual(['DELIVERY', 'DELIVERY', 'TRANSFER']);
    const alone = await post(gh, `/api/v1/sales/deliveries/${o1.doId}/depart`).expect(409);
    expect(alone.body.code).toBe('SAL_DELIVERY_IN_TRIP_CONFLICT');
  });

  it('DST-R08: sopir lain tidak melihat & tidak bisa menjalankan trip ini', async () => {
    const mine = (await drv1.agent.get('/api/v1/driver/trips').expect(200)).body as { id: string }[];
    expect(mine.map((t) => t.id)).toContain(trip.id);
    expect(((await drv2.agent.get('/api/v1/driver/trips').expect(200)).body as { id: string }[]).map((t) => t.id)).not.toContain(trip.id);
    await drv2.agent.get(`/api/v1/driver/trips/${trip.id}`).expect(403);
    await post(drv2, `/api/v1/driver/trips/${trip.id}/depart`, {}).expect(403);
    await drv1.agent.get(`/api/v1/distribution/trips/${trip.id}`).expect(403); // office routes need trip.view
    await post(sa, `/api/v1/driver/trips/${trip.id}/depart`, {}).expect(403);
  });

  it('sopir berangkat: DO keluar dari STAGING, transfer SHIPPED, uang jalan dijurnal — satu transaksi', async () => {
    const d = await post(drv1, `/api/v1/driver/trips/${trip.id}/depart`, { kmStart: 1000 }).expect(200);
    expect(d.body.status).toBe('DEPARTED');
    expect(await balance(ids.stg)).toEqual({ onHand: 0, reserved: 0 });
    expect((await prisma.stockTransfer.findUniqueOrThrow({ where: { id: trfId } })).status).toBe('SHIPPED');
    expect((await prisma.delivery.findUniqueOrThrow({ where: { id: o1.doId } })).status).toBe('IN_TRANSIT');
    const j = await prisma.journalEntry.findFirstOrThrow({ where: { sourceId: trip.id, sourceType: 'TRIP_ADVANCE' }, include: { lines: true } });
    expect(Number(j.total)).toBe(300000);
    const kas = await prisma.cashAccount.findFirstOrThrow({ where: { kind: 'DRIVER', ownerEmployeeId: ids.emp1 } });
    expect(kas.code).toMatch(/^SPR-/);
    await post(drv1, `/api/v1/driver/trips/${trip.id}/depart`, {}).expect(409);
  });
});

describe('konfirmasi drop, COD, tagihan, offline (D5, D6, D8)', () => {
  const op1 = randomUUID();
  it('sebagian wajib alasan; bukti foto + TTD + GPS; faktur dari qty diterima; barang ditolak belum kembali', async () => {
    const stop = trip.stops.find((s) => s.docId === o1.doId)!;
    const url = `/api/v1/driver/trips/${trip.id}/stops/${stop.id}/confirm`;
    const body = { clientOpId: op1, occurredAt: new Date().toISOString(), receiverName: 'Pak Budi', lines: [{ deliveryLineId: o1.lineId, qtyAccepted: '9' }], photo: JPEG, signature: PNG, gps: { lat: -6.2607, lng: 107.1528, accuracy: 12.4 } };
    const noReason = await post(drv1, url, body).expect(422);
    expect(noReason.body.code).toBe('DST_REASON_REQUIRED');
    await post(drv1, url, { ...body, reason: '1 dus basah', photo: 'data:image/png;base64,AAAA' }).expect(422); // not a real PNG
    const ok = await post(drv1, url, { ...body, reason: '1 dus basah' }).expect(200);
    expect(ok.body).toMatchObject({ status: 'APPLIED', replayed: false });
    const s = (ok.body.trip as Trip).stops.find((x) => x.id === stop.id)!;
    expect(s.status).toBe('PARTIAL');
    expect(s.attachments.map((a) => a.kind).sort()).toEqual(['PHOTO', 'SIGNATURE']);
    invoice1 = s.invoice!.id;
    expect(s.invoice!.total).toBe('499500.00'); // 9 × 50.000 + PPN 11%
    const row = await prisma.tripStop.findUniqueOrThrow({ where: { id: stop.id } });
    expect([row.confirmedVia, row.gpsLat?.toString(), row.gpsAccuracy]).toEqual(['DRIVER', '-6.2607', 12]);
    expect((await balance(ids.stg)).onHand).toBe(0); // DST-R06: back to STAGING only when the truck returns
    // Proof images: only people who may see the trip, with nosniff.
    const img = await drv1.agent.get(`/api/v1/driver/attachments/${s.attachments[0]!.id}`).expect(200);
    expect(img.headers['x-content-type-options']).toBe('nosniff');
    await drv2.agent.get(`/api/v1/driver/attachments/${s.attachments[0]!.id}`).expect(403);
    await dsp.agent.get(`/api/v1/distribution/attachments/${s.attachments[0]!.id}`).expect(200);
  });

  it('DST-R09: kirim ulang clientOpId yang sama → hasil sama, tanpa faktur ganda; ID milik orang lain ditolak', async () => {
    const stop = trip.stops.find((s) => s.docId === o1.doId)!;
    const again = await post(drv1, `/api/v1/driver/trips/${trip.id}/stops/${stop.id}/confirm`, { clientOpId: op1, receiverName: 'Pak Budi', reason: '1 dus basah', lines: [{ deliveryLineId: o1.lineId, qtyAccepted: '9' }] }).expect(200);
    expect(again.body).toMatchObject({ status: 'APPLIED', replayed: true });
    expect(await prisma.salesInvoice.count({ where: { deliveryId: o1.doId } })).toBe(1);
    const stolen = await post(dsp, `/api/v1/distribution/trips/${trip.id}/stops/${stop.id}/confirm`, { clientOpId: op1, receiverName: 'X' }).expect(422);
    expect(stolen.body.code).toBe('DST_OP_ID_MISMATCH');
  });

  it('konflik: Dispatcher mengonfirmasi drop yang sudah dikonfirmasi → 409 + masuk "Perlu dicek"', async () => {
    const stop = trip.stops.find((s) => s.docId === o1.doId)!;
    const op = randomUUID();
    const c = await post(dsp, `/api/v1/distribution/trips/${trip.id}/stops/${stop.id}/confirm`, { clientOpId: op, receiverName: 'Bu Ani' }).expect(409);
    expect(c.body.code).toBe('DST_STOP_STATE_CONFLICT');
    await post(dsp, `/api/v1/distribution/trips/${trip.id}/stops/${stop.id}/confirm`, { clientOpId: op, receiverName: 'Bu Ani' }).expect(409); // replay of a conflict stays a conflict
    const list = (await dsp.agent.get('/api/v1/distribution/offline-conflicts').expect(200)).body as { clientOpId: string; kind: string }[];
    expect(list.filter((x) => x.clientOpId === op)).toEqual([expect.objectContaining({ kind: 'STOP_CONFIRM' })]);
    await post(dsp, `/api/v1/distribution/offline-conflicts/${op}/resolve`).expect(204);
    expect(((await dsp.agent.get('/api/v1/distribution/offline-conflicts').expect(200)).body as { clientOpId: string }[]).some((x) => x.clientOpId === op)).toBe(false);
  });

  it('DST-R07: pelanggan COD diterima ⇔ dibayar sebesar faktur; tunai masuk Kas Sopir', async () => {
    const stop = trip.stops.find((s) => s.docId === o2.doId)!;
    expect(stop.cod).toBe(true);
    const url = `/api/v1/driver/trips/${trip.id}/stops/${stop.id}/confirm`;
    const unpaid = await post(drv1, url, { clientOpId: randomUUID(), receiverName: 'Bu Sari' }).expect(422);
    expect(unpaid.body.code).toBe('DST_COD_PAYMENT_REQUIRED');
    const paid = await post(drv1, url, { clientOpId: randomUUID(), receiverName: 'Bu Sari', payment: { method: 'CASH' } }).expect(200);
    const t = paid.body.trip as Trip;
    const s = t.stops.find((x) => x.id === stop.id)!;
    expect([s.status, s.invoice!.total]).toEqual(['DONE', '166500.00']); // 3 DUS (one was short) + PPN
    expect(t.collections).toEqual([expect.objectContaining({ isCod: true, method: 'CASH', amount: '166500.00' })]);
    const ar = await prisma.arItem.findFirstOrThrow({ where: { sourceId: s.invoice!.id } });
    expect(ar.status).toBe('PAID');
    const rcv = await prisma.customerReceipt.findFirstOrThrow({ where: { customerId: ids.cod }, orderBy: { createdAt: 'desc' } });
    expect([rcv.collectorEmployeeId, rcv.collectorId]).toEqual([ids.emp1, null]);
  });

  it('sopir menagih faktur pelanggan pada drop itu (giro → Giro Diterima); transfer cukup "diserahkan"', async () => {
    const stop = trip.stops.find((s) => s.docId === o1.doId)!;
    const url = `/api/v1/driver/trips/${trip.id}/stops/${stop.id}/collect`;
    await post(drv1, url, { clientOpId: randomUUID(), method: 'GIRO', amount: '100000' }).expect(400); // giro number & due date required
    const over = await post(drv1, url, { clientOpId: randomUUID(), method: 'CASH', amount: '999999999' }).expect(422);
    expect(over.body.code).toBe('SAL_OVERPAYMENT');
    await post(drv1, url, { clientOpId: randomUUID(), method: 'CASH', amount: '100000' }).expect(200);
    const g = await post(drv1, url, { clientOpId: randomUUID(), method: 'GIRO', amount: '200000', giroNo: `GD-${RUN}`, giroBank: 'BRI', giroDueDate: plusDays(14) }).expect(200);
    const t = g.body.trip as Trip;
    expect(t.cash.cashCollected).toBe('266500.00');
    expect(t.collections.find((c) => c.method === 'GIRO')!.amount).toBe('200000.00');
    const giro = await prisma.customerReceipt.findFirstOrThrow({ where: { giroNo: `GD-${RUN}` } });
    expect((await prisma.cashAccount.findUniqueOrThrow({ where: { id: giro.cashAccountId } })).code).toBe('GIRO');
    const tr = trip.stops.find((s) => s.kind === 'TRANSFER')!;
    const h = await post(drv1, `/api/v1/driver/trips/${trip.id}/stops/${tr.id}/confirm`, { clientOpId: randomUUID(), receiverName: 'Kepala Toko' }).expect(200);
    expect((h.body.trip as Trip).stops.find((x) => x.id === tr.id)!.status).toBe('DONE');
    expect((await prisma.stockTransfer.findUniqueOrThrow({ where: { id: trfId } })).status).toBe('SHIPPED'); // the store still receives it itself
  });
});

describe('biaya, pulang, tutup trip (D7, D9, ADR-024)', () => {
  it('biaya < batas langsung sah; ≥ Rp 500.000 menunggu Manajer Operasional', async () => {
    const url = `/api/v1/driver/trips/${trip.id}/expenses`;
    const a = await post(drv1, url, { clientOpId: randomUUID(), kind: 'BBM', amount: '150000', notes: 'Solar', photo: JPEG }).expect(200);
    expect((a.body.trip as Trip).expenses.map((e) => e.status)).toEqual(['APPROVED']);
    const b = await post(drv1, url, { clientOpId: randomUUID(), kind: 'LAINNYA', amount: '600000', notes: 'Ganti ban' }).expect(200);
    const t = b.body.trip as Trip;
    expect(t.expenses.map((e) => e.status)).toEqual(['APPROVED', 'PENDING_APPROVAL']);
    expect(t.cash.expensePending).toBe('600000.00');
    trip = t;
  });

  it('pulang: barang yang ditolak kembali ke STAGING; biaya tertunda menahan Tutup trip', async () => {
    await post(drv1, `/api/v1/driver/trips/${trip.id}/return`, { kmEnd: 900 }).expect(422);
    const r = await post(drv1, `/api/v1/driver/trips/${trip.id}/return`, { kmEnd: 1085 }).expect(200);
    expect(r.body.status).toBe('RETURNED');
    expect(await balance(ids.stg)).toEqual({ onHand: 12, reserved: 0 });
    const body = { cashAccountId: ids.kas, settleDate: today, actualDeposit: '0' };
    await post(dsp, `/api/v1/distribution/trips/${trip.id}/settle`, body).expect(403);
    const pending = await post(fs, `/api/v1/distribution/trips/${trip.id}/settle`, body).expect(422);
    expect(pending.body.code).toBe('DST_EXPENSE_PENDING');
  });

  it('biaya ditolak → tanggungan sopir; setoran kurang wajib alasan → Piutang Karyawan; Kas Sopir nol', async () => {
    await decide('TRIP_EXPENSE', trip.expenses[1]!.id, ops, 'REJECT');
    const cur = (await fs.agent.get(`/api/v1/distribution/trips/${trip.id}`).expect(200)).body as Trip;
    expect(cur.expenses.map((e) => e.status)).toEqual(['APPROVED', 'REJECTED']);
    // DST-R11: 300.000 − 150.000 + 266.500 (giro apart).
    expect(cur.cash.expectedDeposit).toBe('416500.00');
    const url = `/api/v1/distribution/trips/${trip.id}/settle`;
    const noReason = await post(fs, url, { cashAccountId: ids.kas, settleDate: today, actualDeposit: '406500' }).expect(422);
    expect(noReason.body.code).toBe('DST_SETTLE_REASON_REQUIRED');
    const s = await post(fs, url, { cashAccountId: ids.kas, settleDate: today, actualDeposit: '406500', reason: 'Uang kembalian kurang' }).expect(200);
    expect(s.body.status).toBe('SETTLED');
    expect(s.body.settlement).toMatchObject({ difference: '-10000.00', expectedDeposit: '416500.00', actualDeposit: '406500.00' });
    const st = await prisma.tripSettlement.findUniqueOrThrow({ where: { tripId: trip.id } });
    const j = await prisma.journalEntry.findFirstOrThrow({ where: { sourceId: st.id, sourceType: 'TRIP_SETTLEMENT' }, include: { lines: true } });
    const accounts = await prisma.account.findMany({ where: { id: { in: j.lines.map((l) => l.accountId) } }, select: { id: true, code: true } });
    const byCode = Object.fromEntries(j.lines.map((l) => [accounts.find((a) => a.id === l.accountId)!.code.replace(/\.\d+$/, ''), Number(l.debit) - Number(l.credit)]));
    expect(byCode).toEqual({ '6-2110': 150000, '1-1100': 406500, '1-1180': 10000, '1-1170': -566500 });
    const kas = await prisma.cashAccount.findFirstOrThrow({ where: { kind: 'DRIVER', ownerEmployeeId: ids.emp1 } });
    const bal = await prisma.journalLine.aggregate({ where: { accountId: kas.accountId }, _sum: { debit: true, credit: true } });
    expect(Number(bal._sum.debit) - Number(bal._sum.credit)).toBe(0);
    await post(fs, url, { cashAccountId: ids.kas, settleDate: today, actualDeposit: '0' }).expect(409);
    await post(drv1, `/api/v1/driver/trips/${trip.id}/expenses`, { clientOpId: randomUUID(), kind: 'BBM', amount: '1' }).expect(409);
  });
});

describe('muatan balik & drop tidak dikunjungi (Q4 C, D9)', () => {
  it('jemput retur & PO; DO yang tidak dikunjungi kembali utuh; trip tanpa uang ditutup tanpa jurnal', async () => {
    // A sales return (approved) to collect, and a PO flagged "dijemput armada".
    const inv = (await sa.agent.get(`/api/v1/sales/invoices/${invoice1}`).expect(200)).body;
    const ret = await post(sa, '/api/v1/sales/returns', { invoiceId: invoice1, reason: 'RUSAK', lines: [{ invoiceLineId: inv.lines[0].id, qty: '1' }] }).expect(201);
    await decide('SRT', ret.body.id, mgr);
    const po = await post(pur, '/api/v1/purchasing/orders', { supplierId: ids.supplier, warehouseId: ids.wh, orderDate: today, lines: [{ productId: ids.bat, uomCode: 'DUS', qty: '5', price: '30000' }] }).expect(201);
    await post(pur, `/api/v1/purchasing/orders/${po.body.id}/submit`, { version: po.body.version }).expect(200);
    await decide('PO', po.body.id, ops);
    const base = { warehouseId: ids.wh, vehicleId: ids.vehicle, driverId: ids.emp2, tripDate: today, cashAdvance: '0' };
    const notFlagged = await post(dsp, '/api/v1/distribution/trips', { ...base, stops: [{ kind: 'PO_PICKUP', docId: po.body.id }] }).expect(422);
    expect(notFlagged.body.code).toBe('DST_STOP_NOT_READY');
    expect((await post(pur, `/api/v1/purchasing/orders/${po.body.id}/pickup`, { pickup: true }).expect(200)).body.pickupByFleet).toBe(true);
    // DO3 again through a pick list, then the trip.
    const pl = await post(gh, '/api/v1/distribution/pick-lists', { warehouseId: ids.wh, deliveryIds: [o3.doId] }).expect(201);
    for (const l of pl.body.lines as { id: string }[]) await post(gh, `/api/v1/distribution/pick-lists/${pl.body.id}/lines/${l.id}/pick`).expect(200);
    await post(gh, `/api/v1/distribution/pick-lists/${pl.body.id}/cancel`).expect(200); // still DRAFT & off-trip: allowed
    const pl2 = await post(gh, '/api/v1/distribution/pick-lists', { warehouseId: ids.wh, deliveryIds: [o3.doId] }).expect(201);
    for (const l of pl2.body.lines as { id: string }[]) await post(gh, `/api/v1/distribution/pick-lists/${pl2.body.id}/lines/${l.id}/pick`).expect(200);
    const t = await post(dsp, '/api/v1/distribution/trips', { ...base, stops: [{ kind: 'DELIVERY', docId: o3.doId }, { kind: 'RETURN_PICKUP', docId: ret.body.id }, { kind: 'PO_PICKUP', docId: po.body.id }] }).expect(201);
    const t2 = t.body as Trip;
    await post(gh, `/api/v1/distribution/pick-lists/${pl2.body.id}/cancel`).expect(409); // on a trip now
    // The Dispatcher runs this one on behalf of the driver (Q1 C).
    await post(dsp, `/api/v1/distribution/trips/${t2.id}/depart`, {}).expect(200);
    const before = await balance(ids.stg);
    const rp = t2.stops.find((s) => s.kind === 'RETURN_PICKUP')!;
    const pp = t2.stops.find((s) => s.kind === 'PO_PICKUP')!;
    const c = await post(dsp, `/api/v1/distribution/trips/${t2.id}/stops/${rp.id}/confirm`, { clientOpId: randomUUID(), pickedUp: [{ label: 'Kopi Sachet Uji', qty: '1' }], photo: JPEG }).expect(200);
    expect((c.body.trip as Trip).stops.find((s) => s.id === rp.id)!.status).toBe('DONE');
    expect((await prisma.tripStop.findUniqueOrThrow({ where: { id: rp.id } })).confirmedVia).toBe('DISPATCHER');
    const empty = await post(dsp, `/api/v1/distribution/trips/${t2.id}/stops/${pp.id}/confirm`, { clientOpId: randomUUID(), pickedUp: [{ label: 'Kopi', qty: '0' }] }).expect(422);
    expect(empty.body.code).toBe('DST_REASON_REQUIRED');
    await post(dsp, `/api/v1/distribution/trips/${t2.id}/stops/${pp.id}/confirm`, { clientOpId: randomUUID(), pickedUp: [{ label: 'Kopi', qty: '0' }], reason: 'Supplier tutup' }).expect(200);
    expect(await balance(ids.stg)).toEqual(before); // pickups do not move stock (the warehouse receives them)
    const back = await post(dsp, `/api/v1/distribution/trips/${t2.id}/return`, {}).expect(200);
    expect((back.body as Trip).stops.map((s) => s.status)).toEqual(['FAILED', 'DONE', 'FAILED']);
    expect((await prisma.delivery.findUniqueOrThrow({ where: { id: o3.doId } })).status).toBe('REJECTED');
    expect((await balance(ids.stg)).onHand).toBe(before.onHand + 24);
    expect((await sa.agent.get(`/api/v1/sales/orders/${o3.soId}`).expect(200)).body.status).toBe('CONFIRMED'); // can be delivered again
    const s = await post(fs, `/api/v1/distribution/trips/${t2.id}/settle`, { cashAccountId: ids.kas, settleDate: today, actualDeposit: '0' }).expect(200);
    expect(s.body.status).toBe('SETTLED');
    const st = await prisma.tripSettlement.findUniqueOrThrow({ where: { tripId: t2.id } });
    expect(st.journalId).toBeNull();
  });
});

describe('laporan, checklist & invarian', () => {
  it('ketepatan kirim, utilisasi armada, biaya per trip, ringkasan', async () => {
    const q = { from: today, to: today };
    const perf = (await dsp.agent.get('/api/v1/distribution/reports/delivery-performance').query(q).expect(200)).body;
    const mine = perf.byCustomer.filter((r: { key: string }) => [ids.credit, ids.cod].includes(r.key)).map((r: { key: string; full: number; partial: number; failed: number }) => [r.key, r.full, r.partial, r.failed]);
    expect(mine).toEqual(expect.arrayContaining([[ids.credit, 0, 1, 1], [ids.cod, 1, 0, 0]]));
    const fleet = (await dsp.agent.get('/api/v1/distribution/reports/fleet-utilization').query(q).expect(200)).body as { vehicle: { id: string }; trips: number; km: number; expense: string }[];
    expect(fleet.find((f) => f.vehicle.id === ids.vehicle)).toMatchObject({ trips: 2, km: 85, expense: '150000.00' });
    const exp = (await dsp.agent.get('/api/v1/distribution/reports/expenses').query(q).expect(200)).body as { trip: { id: string }; bbm: string; total: string; difference: string }[];
    expect(exp.find((e) => e.trip.id === trip.id)).toMatchObject({ bbm: '150000.00', total: '150000.00', difference: '-10000.00' });
    await sa.agent.get('/api/v1/distribution/reports/expenses').query(q).expect(403);
    const sum = (await dsp.agent.get('/api/v1/distribution/summary').expect(200)).body;
    expect(sum).toEqual(expect.objectContaining({ tripsOnRoad: 0, tripsToSettle: 0 }));
  });

  it('DST-R12: checklist Kas Sopir, piutang, persediaan; jurnal seimbang; reservasi tidak melebihi stok', async () => {
    await flush();
    const ck = (await admin.agent.get('/api/v1/accounting/periods/checklist').query({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }).expect(200)).body;
    const item = (k: string) => ck.items.find((i: { key: string }) => i.key === k);
    expect(item('driverCash')).toMatchObject({ ok: true });
    expect(item('ar').ok).toBe(true);
    expect(item('inventory').ok).toBe(true);
    const unbalanced = await prisma.$queryRaw<{ id: string }[]>`SELECT entry_id AS id FROM accounting.journal_lines GROUP BY entry_id HAVING SUM(debit) <> SUM(credit)`;
    expect(unbalanced).toEqual([]);
    const reserved = await prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM inventory.stock_balances WHERE qty_reserved < 0 OR qty_reserved > GREATEST(qty_on_hand, 0)`;
    expect(Number(reserved[0]!.n)).toBe(0);
    // Every reservation row of a delivery line belongs to a delivery that has not left yet.
    const stray = await prisma.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(*) AS n FROM sales.so_reservations r JOIN sales.delivery_lines dl ON dl.id = r.delivery_line_id JOIN sales.deliveries d ON d.id = dl.delivery_id WHERE d.status <> 'DRAFT'`;
    expect(Number(stray[0]!.n)).toBe(0);
  });
});
