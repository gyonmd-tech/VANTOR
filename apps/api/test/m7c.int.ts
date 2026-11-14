/** M7c POS devices & controls (spec m7c-pos-devices, ADR-029): device profile, voids, drawer events, no-receipt returns, control report, customer display. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHmac, webcrypto } from 'node:crypto';
import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { argon2id } from 'hash-wasm';
import { uuidv7 } from '@vantor/domain-kit';
import { signedEventText, type ControlRowDto, type OfflinePackDto, type SyncResultDto } from '@vantor/contracts';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import type { Actor } from '../src/platform/auth/actor.js';
import { InventoryFacade } from '../src/modules/inventory/public/inventory.facade.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let seeded: Awaited<ReturnType<typeof createTestApp>>['seeded'];
type Agent = Awaited<ReturnType<typeof loginAs>> & { id: string; username: string };
let admin: Agent;
let head: Agent;
let kasir: Agent;

const RUN = `C${Date.now().toString(36).toUpperCase().slice(-5)}`;
const PW = 'Rahasia-Uji-12345';
const PIN = { head: '582916', kasir: '831905' };
const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const ids = { store: '', wh: '', rak: '', teh: '', kopi: '', daging: '', terminal: '', session: '' };
let device = '';
const post = (a: Agent, url: string, body?: object) => a.agent.post(url).set('x-csrf-token', a.csrf).send(body ?? {});
const reg = (a: Agent, url: string, body?: object) => a.agent.post(url).set('x-csrf-token', a.csrf).set('x-pos-terminal', ids.terminal).set('x-pos-device', device).send(body ?? {});
const regGet = (a: Agent, url: string) => a.agent.get(url).set('x-pos-terminal', ids.terminal).set('x-pos-device', device);
const dev = () => request(app.getHttpServer());
const adminActor = (): Actor => ({ userId: seeded.adminId, companyId: seeded.companyId, username: 'admin', fullName: 'Admin', roles: ['ADMIN'], roleIds: [], permissions: new Set(), branchIds: [], sessionId: '', requestId: uuidv7(), ip: null });
const now = () => new Date().toISOString();
const voidRow = (kind: 'LINE' | 'QTY' | 'CART', productId: string | null, qty: string, amount: string, lines = 1) => ({ clientId: uuidv7(), kind, productId, uomCode: productId ? 'PCS' : null, qty, amount, lines, occurredAt: now() });

async function makeUser(username: string, role: string, pin: string): Promise<Agent> {
  const r = await post(admin, '/api/v1/users', { username, fullName: `Uji ${username}`, password: PW, roleIds: [seeded.roleIds[role]!], branchIds: [ids.store] }).expect(201);
  const a = { ...(await loginAs(app, username, PW)), id: r.body.id as string, username };
  await a.agent.put('/api/v1/me/pin').set('x-csrf-token', a.csrf).send({ currentPassword: PW, pin, pinConfirm: pin }).expect(200);
  return a;
}
async function pin(kind: string, value?: string) {
  return (await reg(kasir, '/api/v1/pos/overrides', { kind, username: head.username, pin: PIN.head, value: value ?? null }).expect(200)).body.token as string;
}
async function preview(lines: object[]) {
  return (await reg(kasir, '/api/v1/pos/sales/preview', { customerId: null, lines }).expect(200)).body as { total: string };
}

beforeAll(async () => {
  ({ app, prisma, seeded } = await createTestApp());
  admin = { ...(await loginAs(app, 'admin', ADMIN_PASSWORD)), id: seeded.adminId, username: 'admin' };
  ids.store = (await post(admin, '/api/v1/branches', { code: `KD${RUN}`, name: 'Toko Uji Perangkat', kind: 'STORE' }).expect(201)).body.id;
  admin = { ...(await loginAs(app, 'admin', ADMIN_PASSWORD)), id: seeded.adminId, username: 'admin' };
  ids.wh = (await post(admin, '/api/v1/warehouses', { branchId: ids.store, code: `WD${RUN}`, name: 'Gudang Toko Perangkat' }).expect(201)).body.id;
  ids.rak = (await post(admin, `/api/v1/warehouses/${ids.wh}/locations`, { code: 'RAK', name: 'Rak display', type: 'DISPLAY' }).expect(201)).body.id;
  await post(admin, `/api/v1/warehouses/${ids.wh}/locations`, { code: 'KRT', name: 'Karantina', type: 'QUARANTINE' }).expect(201);
  await post(admin, '/api/v1/accounting/cash-accounts', { code: `KD${RUN}`.slice(0, 16), name: 'Brankas Toko Perangkat', kind: 'CASH', branchId: ids.store }).expect(201);
  const categoryId = (await prisma.category.findFirstOrThrow({ where: { code: 'UMUM' } })).id;
  ids.teh = (await post(admin, '/api/v1/products', { code: `TD-${RUN}`, name: 'Teh Perangkat', categoryId, baseUom: 'PCS' }).expect(201)).body.id;
  ids.kopi = (await post(admin, '/api/v1/products', { code: `KD-${RUN}`, name: 'Kopi Perangkat', categoryId, baseUom: 'PCS' }).expect(201)).body.id;
  ids.daging = (await post(admin, '/api/v1/products', { code: `DG-${RUN}`, name: 'Daging Sapi', categoryId, baseUom: 'KG', soldByWeight: true }).expect(201)).body.id;
  const retail = (await prisma.priceList.findFirstOrThrow({ where: { code: 'RETAIL' } })).id;
  const price = (productId: string, uomCode: string, p: string) => admin.agent.put('/api/v1/pricing/prices').set('x-csrf-token', admin.csrf).send({ priceListId: retail, productId, uomCode, minQty: '1', price: p, validFrom: today }).expect(200);
  await price(ids.teh, 'PCS', '5000');
  await price(ids.kopi, 'PCS', '20000');
  await price(ids.daging, 'KG', '120000');
  const receive = (productId: string, qty: string, cost: string) => prisma.tx((tx) => app.get(InventoryFacade).receive(tx, adminActor(), { warehouseId: ids.wh, locationId: ids.rak, movementType: 'OPENING', sourceType: 'TEST', sourceId: uuidv7(), sourceNo: `OPEN-${RUN}`, lines: [{ productId, qtyBase: qty, unitCost: cost }] }));
  await receive(ids.teh, '100', '3500');
  await receive(ids.kopi, '20', '14000');
  await receive(ids.daging, '30', '90000');
  head = await makeUser(`dhead.${RUN.toLowerCase()}`, 'STORE_HEAD', PIN.head);
  kasir = await makeUser(`dksr.${RUN.toLowerCase()}`, 'CASHIER', PIN.kasir);
  ids.terminal = (await post(head, '/api/v1/store/terminals', { code: `KD-${RUN}`, name: 'Kasir perangkat', warehouseId: ids.wh }).expect(201)).body.id;
  const code = (await post(head, `/api/v1/store/terminals/${ids.terminal}/activation`).expect(200)).body.activationCode as string;
  device = (await post(kasir, '/api/v1/pos/activate', { terminalCode: `KD-${RUN}`, activationCode: code }).expect(200)).body.token;
}, 240_000);
afterAll(async () => app?.close());

describe('device profile (ADR-029 §1)', () => {
  it('defaults, then a saved profile reaches the register with the weighed-barcode config', async () => {
    let ctx = (await regGet(kasir, '/api/v1/pos/context').expect(200)).body;
    expect(ctx.terminal.deviceProfile).toMatchObject({ printer: { kind: 'BROWSER' }, display: { kind: 'OFF' }, scale: { kind: 'NONE' } });
    expect(ctx.weighed).toMatchObject({ prefix: '2', pluLength: 5, value: 'WEIGHT', decimals: 3 });
    await head.agent
      .put(`/api/v1/store/terminals/${ids.terminal}`)
      .set('x-csrf-token', head.csrf)
      .send({ code: `KD-${RUN}`, name: 'Kasir perangkat', warehouseId: ids.wh, receiptWidth: 58, isActive: true, deviceProfile: { printer: { kind: 'SIMULATOR', cut: true, drawerOnCash: true }, display: { kind: 'PAIRED' }, scale: { kind: 'SIMULATOR', baudRate: 9600 }, edc: { kind: 'SIMULATOR' } } })
      .expect(200);
    ctx = (await regGet(kasir, '/api/v1/pos/context').expect(200)).body;
    expect(ctx.terminal.deviceProfile).toMatchObject({ printer: { kind: 'SIMULATOR' }, display: { kind: 'PAIRED' }, scale: { kind: 'SIMULATOR', baudRate: 9600 }, edc: { kind: 'SIMULATOR' } });
    const cat = (await regGet(kasir, '/api/v1/pos/catalog').expect(200)).body as { productId: string; soldByWeight: boolean }[];
    expect(cat.find((p) => p.productId === ids.daging)?.soldByWeight).toBe(true);
    expect(cat.find((p) => p.productId === ids.teh)?.soldByWeight).toBe(false);
  });

  it('opens a day and a session', async () => {
    await reg(kasir, '/api/v1/pos/days/open', { clientId: uuidv7() }).expect(200);
    ids.session = (await reg(kasir, '/api/v1/pos/sessions/open', { clientId: uuidv7(), count: { '100000': 5 } }).expect(200)).body.session.id;
  });
});

describe('voids & weighed lines (POS-R25/R28)', () => {
  it('a sale carries its voids and the weight source of each weighed line', async () => {
    const lines = [
      { productId: ids.teh, uomCode: 'PCS', qty: '2' },
      { productId: ids.daging, uomCode: 'KG', qty: '0.75', weightSource: 'MANUAL' },
      { productId: ids.daging, uomCode: 'KG', qty: '0.5', weightSource: 'BARCODE' },
    ];
    const p = await preview(lines);
    const voids = [voidRow('LINE', ids.kopi, '1', '20000.00'), voidRow('QTY', ids.teh, '1', '5000.00')];
    const body = { clientId: uuidv7(), lines, payments: [{ method: 'CASH', amount: '500000' }], expectedTotal: p.total, voids };
    const r = await reg(kasir, '/api/v1/pos/sales', body).expect(201);
    const saved = await prisma.posSaleLine.findMany({ where: { saleId: r.body.id }, orderBy: { lineNo: 'asc' } });
    expect(saved.map((l) => l.weightSource)).toEqual([null, 'MANUAL', 'BARCODE']);
    expect(await prisma.posVoid.count({ where: { sessionId: ids.session } })).toBe(2);
    // The receipt replayed (retry after a timeout) does not double the voids.
    await reg(kasir, '/api/v1/pos/sales', body).expect(201);
    expect(await prisma.posVoid.count({ where: { sessionId: ids.session } })).toBe(2);
  });

  it('a cancelled cart is posted on its own; two more manual weighings', async () => {
    const cart = [voidRow('LINE', ids.teh, '3', '15000.00'), voidRow('CART', null, '0', '35000.00', 2)];
    await reg(kasir, '/api/v1/pos/voids', { voids: cart }).expect(204);
    await reg(kasir, '/api/v1/pos/voids', { voids: cart }).expect(204);
    const v = await prisma.posVoid.findMany({ where: { sessionId: ids.session } });
    expect(v).toHaveLength(4);
    expect(v.find((x) => x.kind === 'CART')).toMatchObject({ lines: 2, cashierId: kasir.id, offline: false });
    for (const qty of ['1.2', '0.9']) {
      const lines = [{ productId: ids.daging, uomCode: 'KG', qty, weightSource: 'MANUAL' }];
      const p = await preview(lines);
      await reg(kasir, '/api/v1/pos/sales', { clientId: uuidv7(), lines, payments: [{ method: 'CASH', amount: '200000' }], expectedTotal: p.total }).expect(201);
    }
  });

  it('drawer opened events are logged (POS-R24)', async () => {
    await reg(kasir, '/api/v1/pos/drawer-events', { reason: 'SALE', ref: 'X-1', occurredAt: now() }).expect(204);
    await reg(kasir, '/api/v1/pos/drawer-events', { reason: 'TEST', ref: null, occurredAt: now() }).expect(204);
    await reg(kasir, '/api/v1/pos/drawer-events', { reason: 'NONSENSE', ref: null, occurredAt: now() }).expect(400);
    const ev = await prisma.posDrawerEvent.findMany({ where: { terminalId: ids.terminal } });
    expect(ev.map((e) => e.reason).sort()).toEqual(['SALE', 'TEST']);
    expect(ev.every((e) => e.cashierId === kasir.id && e.sessionId === ids.session)).toBe(true);
  });
});

describe('offline voids & drawer events (signed sync)', () => {
  it('VOID and DRAWER events from the queue are recorded as offline', async () => {
    const pack = (await dev().get('/api/v1/pos/offline-pack').set('x-pos-terminal', ids.terminal).set('x-pos-device', device).expect(200)).body as OfflinePackDto;
    const p = pack.users.find((u) => u.id === kasir.id)!.pin!;
    const out = await argon2id({ password: PIN.kasir, salt: Buffer.from(p.salt, 'base64'), parallelism: p.p, iterations: p.t, memorySize: p.m, hashLength: p.hashLength, outputType: 'binary' });
    const k = await webcrypto.subtle.importKey('raw', out, 'AES-GCM', false, ['decrypt']);
    const key = new Uint8Array(await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(p.iv, 'base64') }, k, Buffer.from(p.sealed, 'base64')));
    const envelope = (event: object) => {
      const e = { payload: JSON.stringify(event), actorId: kasir.id, occurredAt: now(), packId: pack.id };
      return { ...e, signature: createHmac('sha256', key).update(signedEventText(e)).digest('hex'), approval: null };
    };
    const events = [
      envelope({ type: 'VOID', clientId: uuidv7(), sessionId: ids.session, voids: [voidRow('LINE', ids.teh, '1', '5000.00'), voidRow('QTY', ids.kopi, '1', '20000.00')] }),
      envelope({ type: 'DRAWER', clientId: uuidv7(), sessionId: ids.session, drawer: { reason: 'CASH_MOVE', ref: null, occurredAt: now() } }),
    ];
    const r = await dev().post('/api/v1/pos/sync').set('x-pos-terminal', ids.terminal).set('x-pos-device', device).send({ events, queued: 2 }).expect(200);
    expect((r.body.results as SyncResultDto[]).map((x) => x.status)).toEqual(['OK', 'OK']);
    expect(await prisma.posVoid.count({ where: { sessionId: ids.session, offline: true } })).toBe(2);
    expect(await prisma.posDrawerEvent.count({ where: { terminalId: ids.terminal, reason: 'CASH_MOVE' } })).toBe(1);
  });
});

describe('returns without a receipt (POS-R27)', () => {
  it('quotes the lowest price of the last 30 days, else retail', async () => {
    const teh = (await regGet(kasir, `/api/v1/pos/returns/no-receipt/quote?productId=${ids.teh}&uomCode=PCS`).expect(200)).body;
    expect(teh).toMatchObject({ source: 'MIN_30D', name: 'Teh Perangkat', limits: { maxAmount: 200000, perDay: 3, usedToday: 0 } });
    expect(Number(teh.unitPrice)).toBe(5000);
    const kopi = (await regGet(kasir, `/api/v1/pos/returns/no-receipt/quote?productId=${ids.kopi}&uomCode=PCS`).expect(200)).body;
    expect(kopi).toMatchObject({ source: 'RETAIL' });
    expect(Number(kopi.unitPrice)).toBe(20000);
  });

  it('needs the store head PIN, stays within the amount and the daily count; cash or voucher only', async () => {
    const body = (qty: string, overrideToken: string, refundMethod = 'CASH') => ({ clientId: uuidv7(), lines: [{ productId: ids.teh, uomCode: 'PCS', qty, condition: 'GOOD' }], refundMethod, reason: 'struk hilang', overrideToken });
    // No valid token → refused.
    await reg(kasir, '/api/v1/pos/returns/no-receipt', body('1', 'x'.repeat(32))).expect(422);
    // ORIGINAL is not allowed without a receipt (validation).
    await reg(kasir, '/api/v1/pos/returns/no-receipt', body('1', await pin('RETURN'), 'ORIGINAL')).expect(400);
    // 50 × 5.000 (+VAT) > 200.000.
    expect((await reg(kasir, '/api/v1/pos/returns/no-receipt', body('50', await pin('RETURN'))).expect(422)).body.code).toBe('POS_NO_RECEIPT_LIMIT');
    const first = await reg(kasir, '/api/v1/pos/returns/no-receipt', body('1', await pin('RETURN'))).expect(201);
    expect(first.body).toMatchObject({ sale: null, noReceipt: true, refundMethod: 'CASH' });
    await reg(kasir, '/api/v1/pos/returns/no-receipt', body('1', await pin('RETURN'), 'VOUCHER')).expect(201);
    await reg(kasir, '/api/v1/pos/returns/no-receipt', body('2', await pin('RETURN'))).expect(201);
    expect((await reg(kasir, '/api/v1/pos/returns/no-receipt', body('1', await pin('RETURN'))).expect(422)).body.code).toBe('POS_NO_RECEIPT_LIMIT');
    const saved = await prisma.posReturn.findMany({ where: { terminalId: ids.terminal } });
    expect(saved).toHaveLength(3);
    expect(saved.every((r) => r.noReceipt && r.saleId === null && r.overrideId !== null)).toBe(true);
  });
});

describe('control report (C12)', () => {
  it('per cashier per day, with flags; the detail lists voids and no-receipt returns', async () => {
    // Two more voids → 7 line/qty voids + 1 cancelled cart in the session (> 5).
    await reg(kasir, '/api/v1/pos/voids', { voids: [voidRow('LINE', ids.teh, '1', '5000.00'), voidRow('LINE', ids.teh, '1', '5000.00')] }).expect(204);
    const rows = (await head.agent.get(`/api/v1/store/control?branchId=${ids.store}&from=${today}&to=${today}`).expect(200)).body as ControlRowDto[];
    const row = rows.find((r) => r.cashier.id === kasir.id)!;
    expect(row).toMatchObject({ date: today, voids: 7, cartCancels: 1, maxVoidsInSession: 7, noReceiptReturns: 3, manualWeights: 3, sales: 3 });
    expect(row.flags).toEqual(expect.arrayContaining(['VOIDS', 'MANUAL_WEIGHT']));
    expect(row.flags).not.toContain('NO_RECEIPT'); // 3 is not above the threshold of 3
    const flagged = (await head.agent.get(`/api/v1/store/control?branchId=${ids.store}&from=${today}&to=${today}&flaggedOnly=true`).expect(200)).body as ControlRowDto[];
    expect(flagged.map((r) => r.cashier.id)).toContain(kasir.id);
    const d = (await head.agent.get(`/api/v1/store/control/detail?branchId=${ids.store}&cashierId=${kasir.id}&date=${today}`).expect(200)).body;
    expect(d.voids).toHaveLength(8);
    expect(d.voids.filter((v: { offline: boolean }) => v.offline)).toHaveLength(2);
    expect(d.noReceiptReturns).toHaveLength(3);
    expect(d.noReceiptReturns[0]).toMatchObject({ reason: 'struk hilang', approver: expect.any(String) });
    // The dashboard counts flagged cashiers of today.
    const s = (await head.agent.get('/api/v1/store/summary').expect(200)).body;
    expect(s.flaggedCashiers).toBeGreaterThanOrEqual(1);
    // A cashier cannot read the report.
    await kasir.agent.get(`/api/v1/store/control?from=${today}&to=${today}`).expect(403);
  });
});

/** Counted notes for an amount (largest first; the rest under 100 is a small variance). */
function countOf(amount: number): Record<string, number> {
  const out: Record<string, number> = {};
  let left = Math.floor(amount);
  for (const d of [100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100]) {
    const n = Math.floor(left / d);
    if (n) out[String(d)] = n;
    left -= n * d;
  }
  return out;
}

describe('closing (the shared test DB must not keep open sessions: stock out without COGS)', () => {
  it('closes the session and the day', async () => {
    const cur = (await regGet(kasir, '/api/v1/pos/sessions/current').expect(200)).body as { expectedCash: string };
    await reg(kasir, '/api/v1/pos/sessions/close', { count: countOf(Number(cur.expectedCash)), note: 'Tutup tes M7c' }).expect(200);
    await reg(kasir, '/api/v1/pos/days/close').expect(200);
  });
});

describe('customer display pairing (POS-R29)', () => {
  it('code → read-only token; snapshots flow; a revoked terminal ends the display', async () => {
    const pair = (await reg(kasir, '/api/v1/pos/display/pair').expect(200)).body as { code: string };
    expect(pair.code).toMatch(/^[A-Z0-9]{6}$/);
    await dev().post('/api/v1/pos/display/claim').send({ code: 'ZZZZZ9' }).expect(422);
    const claim = (await dev().post('/api/v1/pos/display/claim').send({ code: pair.code }).expect(200)).body as { token: string; terminal: { code: string } };
    expect(claim.terminal.code).toBe(`KD-${RUN}`);
    // One code, one display.
    await dev().post('/api/v1/pos/display/claim').send({ code: pair.code }).expect(422);
    await dev().get('/api/v1/pos/display/current').expect(403);
    const snap = { state: 'CART', store: 'Toko Uji Perangkat', lines: [{ name: 'Teh Perangkat', qty: '2', uom: 'PCS', amount: '10000.00', note: null, isBonus: false }], saving: '0', total: '11100.00', paid: null, change: null, message: null, at: now() };
    // Only the register (device headers) can push.
    await dev().post('/api/v1/pos/display/snapshot').set('x-pos-terminal', ids.terminal).set('x-pos-device', 'salah').send(snap).expect(403);
    const pushed = (await dev().post('/api/v1/pos/display/snapshot').set('x-pos-terminal', ids.terminal).set('x-pos-device', device).send(snap).expect(200)).body as { version: number };
    const cur = (await dev().get('/api/v1/pos/display/current').set('x-display-token', claim.token).expect(200)).body;
    expect(cur).toMatchObject({ version: pushed.version, snapshot: { state: 'CART', total: '11100.00' } });
    expect((await dev().get(`/api/v1/pos/display/current?since=${pushed.version}`).set('x-display-token', claim.token).expect(200)).body.snapshot).toBeNull();
    // The display token is not a register token.
    await dev().get('/api/v1/pos/context').set('x-pos-terminal', ids.terminal).set('x-pos-device', claim.token).expect(401);
    await post(head, `/api/v1/store/terminals/${ids.terminal}/revoke`).expect(200);
    await dev().get('/api/v1/pos/display/current').set('x-display-token', claim.token).expect(403);
  });
});
