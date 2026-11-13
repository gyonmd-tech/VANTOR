/** M7b POS offline (spec m7b-pos-offline, ADR-028): pack, signed sync, offline PIN, number blocks, "Perlu dicek". */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHmac, webcrypto } from 'node:crypto';
import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { argon2id } from 'hash-wasm';
import { uuidv7 } from '@vantor/domain-kit';
import { priceLines, receiptTotals } from '@vantor/pos-core';
import { rangeDocNo, signedApprovalText, signedEventText, type OfflinePackDto, type SyncResultDto } from '@vantor/contracts';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import type { Actor } from '../src/platform/auth/actor.js';
import { InventoryFacade } from '../src/modules/inventory/public/inventory.facade.js';
import { PosFacade } from '../src/modules/pos/public/pos.facade.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let seeded: Awaited<ReturnType<typeof createTestApp>>['seeded'];
type Agent = Awaited<ReturnType<typeof loginAs>> & { id: string; username?: string };
let admin: Agent;
let head: Agent;
let kasir: Agent;
let kasir2: Agent;

const RUN = `B${Date.now().toString(36).toUpperCase().slice(-5)}`;
const PW = 'Rahasia-Uji-12345';
const PIN = { head: '482916', kasir: '731905', kasir2: '650284' };
const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const ids = { store: '', wh: '', rak: '', teh: '', kopi: '', qris: '', terminal: '', safe: '' };
let device = '';
let pack: OfflinePackDto;
const keys: Record<string, Uint8Array> = {};
const state = { day: '', s1: '', s2: '', sale1: '', sale1Line: '', n: 0, oddTotal: '' };
const post = (a: Agent, url: string, body?: object) => a.agent.post(url).set('x-csrf-token', a.csrf).send(body ?? {});
const adminActor = (): Actor => ({ userId: seeded.adminId, companyId: seeded.companyId, username: 'admin', fullName: 'Admin', roles: ['ADMIN'], roleIds: [], permissions: new Set(), branchIds: [], sessionId: '', requestId: uuidv7(), ip: null });

/** What the register does: no cookie, only the device headers. */
const dev = () => request(app.getHttpServer());
const getPack = () => dev().get('/api/v1/pos/offline-pack?queued=3').set('x-pos-terminal', ids.terminal).set('x-pos-device', device);
const sync = (events: object[]) => dev().post('/api/v1/pos/sync').set('x-pos-terminal', ids.terminal).set('x-pos-device', device).send({ events, queued: events.length });

/** Open the signing key with the typed PIN (hash-wasm + Web Crypto, as in the browser). */
async function openKey(userId: string, pin: string): Promise<Uint8Array> {
  const p = pack.users.find((u) => u.id === userId)!.pin!;
  const out = await argon2id({ password: pin, salt: Buffer.from(p.salt, 'base64'), parallelism: p.p, iterations: p.t, memorySize: p.m, hashLength: p.hashLength, outputType: 'binary' });
  const k = await webcrypto.subtle.importKey('raw', out, 'AES-GCM', false, ['decrypt']);
  return new Uint8Array(await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(p.iv, 'base64') }, k, Buffer.from(p.sealed, 'base64')));
}
const hmac = (key: Uint8Array, text: string) => createHmac('sha256', key).update(text).digest('hex');
function envelope(actorId: string, event: { clientId: string } & Record<string, unknown>, approval?: { approverId: string; kind: 'DISCOUNT' | 'RETURN' | 'CASH_DROP' | 'PETTY_CASH'; value: string | null }, signAs = actorId) {
  const payload = JSON.stringify(event);
  const e = { payload, actorId, occurredAt: new Date().toISOString(), packId: pack.id };
  return { ...e, signature: hmac(keys[signAs]!, signedEventText(e)), approval: approval ? { ...approval, signature: hmac(keys[approval.approverId]!, signedApprovalText(event.clientId, approval.kind, approval.value)) } : null };
}
/** Price a basket with the pack, exactly like the register (pos-core). */
function basket(lines: { productId: string; uomCode: string; qty: string; discPct: string }[]) {
  const products = new Map(pack.products.map((p) => [p.id, p]));
  const priced = priceLines(lines, { product: (id) => products.get(id), price: (p, u) => pack.snapshot.prices[`${p}|${u}`] ?? null, promos: pack.snapshot.promos });
  const total = receiptTotals(priced.map((l) => l.amount), pack.tax).total;
  return { lines, priced: priced.map((l) => ({ id: uuidv7(), productId: l.productId, uomCode: l.uomCode, qty: l.qty, discPct: l.discPct, listPrice: l.listPrice, promoPct: l.promoPct, netPrice: l.netPrice, amount: l.amount, isBonus: l.isBonus, promotionId: l.promotionId })), total };
}
/** Ledger − sub-ledger gap of the POS checklist items (the shared test DB keeps older runs: compare deltas). */
async function gaps() {
  const pos = app.get(PosFacade);
  const all = async (key: string) => Number((await prisma.$queryRaw<{ v: string | null }[]>`
    SELECT SUM(l.debit - l.credit)::text AS v FROM accounting.journal_lines l JOIN accounting.account_mappings m ON m.account_id = l.account_id AND m.company_id = l.company_id
    WHERE l.company_id = ${seeded.companyId}::uuid AND m.key = ${key}`)[0]?.v ?? 0);
  const r = (n: number) => Math.round(n) + 0;
  return {
    drawer: r((await all('DRAWER_CASH')) - Number(await pos.openFloats(prisma, seeded.companyId, '2099-12-31'))),
    card: r((await all('CARD_RECEIVABLE')) - Number(await pos.cardOutstanding(prisma, seeded.companyId, '2099-12-31'))),
    voucher: r(-(await all('VOUCHER_LIABILITY')) - Number(await pos.voucherOutstanding(prisma, seeded.companyId, '2099-12-31'))),
  };
}
let gapsBefore: Awaited<ReturnType<typeof gaps>>;
const nextNo = () => rangeDocNo(pack.ranges[0]!.prefix, pack.ranges[0]!.startNo + state.n++);
const statuses = (r: { body: { results: SyncResultDto[] } }) => r.body.results.map((x) => x.status);

async function makeUser(username: string, role: string, pin: string): Promise<Agent> {
  const r = await post(admin, '/api/v1/users', { username, fullName: `Uji ${username}`, password: PW, roleIds: [seeded.roleIds[role]!], branchIds: [ids.store] }).expect(201);
  const a = { ...(await loginAs(app, username, PW)), id: r.body.id as string, username };
  await a.agent.put('/api/v1/me/pin').set('x-csrf-token', a.csrf).send({ currentPassword: PW, pin, pinConfirm: pin }).expect(200);
  return a;
}

beforeAll(async () => {
  ({ app, prisma, seeded } = await createTestApp());
  admin = { ...(await loginAs(app, 'admin', ADMIN_PASSWORD)), id: seeded.adminId };
  ids.store = (await post(admin, '/api/v1/branches', { code: `KO${RUN}`, name: 'Toko Uji Offline', kind: 'STORE' }).expect(201)).body.id;
  admin = { ...(await loginAs(app, 'admin', ADMIN_PASSWORD)), id: seeded.adminId };
  ids.wh = (await post(admin, '/api/v1/warehouses', { branchId: ids.store, code: `WO${RUN}`, name: 'Gudang Toko Offline' }).expect(201)).body.id;
  ids.rak = (await post(admin, `/api/v1/warehouses/${ids.wh}/locations`, { code: 'RAK', name: 'Rak display', type: 'DISPLAY' }).expect(201)).body.id;
  await post(admin, `/api/v1/warehouses/${ids.wh}/locations`, { code: 'KRT', name: 'Karantina', type: 'QUARANTINE' }).expect(201);
  ids.safe = (await post(admin, '/api/v1/accounting/cash-accounts', { code: `KO${RUN}`.slice(0, 16), name: 'Brankas Toko Offline', kind: 'CASH', branchId: ids.store }).expect(201)).body.id;
  const categoryId = (await prisma.category.findFirstOrThrow({ where: { code: 'UMUM' } })).id;
  ids.teh = (await post(admin, '/api/v1/products', { code: `TO-${RUN}`, name: 'Teh Offline', categoryId, baseUom: 'PCS' }).expect(201)).body.id;
  ids.kopi = (await post(admin, '/api/v1/products', { code: `KO-${RUN}`, name: 'Kopi Offline', categoryId, baseUom: 'PCS' }).expect(201)).body.id;
  const retail = (await prisma.priceList.findFirstOrThrow({ where: { code: 'RETAIL' } })).id;
  const price = (productId: string, p: string) => admin.agent.put('/api/v1/pricing/prices').set('x-csrf-token', admin.csrf).send({ priceListId: retail, productId, uomCode: 'PCS', minQty: '1', price: p, validFrom: today }).expect(200);
  await price(ids.teh, '5000');
  await price(ids.kopi, '20000');
  const receive = (productId: string, qty: string, cost: string) => prisma.tx((tx) => app.get(InventoryFacade).receive(tx, adminActor(), { warehouseId: ids.wh, locationId: ids.rak, movementType: 'OPENING', sourceType: 'TEST', sourceId: uuidv7(), sourceNo: `OPEN-${RUN}`, lines: [{ productId, qtyBase: qty, unitCost: cost }] }));
  await receive(ids.teh, '100', '3500');
  await receive(ids.kopi, '20', '14000');
  ids.qris = (await prisma.posPaymentProvider.findFirstOrThrow({ where: { code: 'QRIS-BRI' } })).id;
  head = await makeUser(`ohead.${RUN.toLowerCase()}`, 'STORE_HEAD', PIN.head);
  kasir = await makeUser(`oksr.${RUN.toLowerCase()}`, 'CASHIER', PIN.kasir);
  kasir2 = await makeUser(`oksr2.${RUN.toLowerCase()}`, 'CASHIER', PIN.kasir2);
  ids.terminal = (await post(head, '/api/v1/store/terminals', { code: `KO-${RUN}`, name: 'Kasir offline', warehouseId: ids.wh }).expect(201)).body.id;
  const code = (await post(head, `/api/v1/store/terminals/${ids.terminal}/activation`).expect(200)).body.activationCode as string;
  gapsBefore = await gaps();
  device = (await post(kasir, '/api/v1/pos/activate', { terminalCode: `KO-${RUN}`, activationCode: code }).expect(200)).body.token;
}, 240_000);
afterAll(async () => app?.close());

describe('offline pack (ADR-028 §2–3, §7)', () => {
  it('needs only the device token; carries prices, PIN material and a number block', async () => {
    await dev().get('/api/v1/pos/offline-pack').set('x-pos-terminal', ids.terminal).set('x-pos-device', 'salah').expect(403);
    pack = (await getPack().expect(200)).body;
    expect(Date.parse(pack.expiresAt) - Date.parse(pack.createdAt)).toBe(24 * 3_600_000);
    expect(pack.snapshot.prices[`${ids.teh}|PCS`]).toBe('5000.00');
    expect(pack.ranges).toEqual([expect.objectContaining({ prefix: `KO-${RUN}`, startNo: 1, endNo: 500, status: 'ACTIVE' })]);
    const names = pack.users.map((u) => u.username);
    expect(names).toEqual(expect.arrayContaining([head.username, kasir.username, kasir2.username]));
    expect(pack.users.find((u) => u.id === head.id)).toMatchObject({ canOverride: true, pin: expect.objectContaining({ hashLength: 32 }) });
    // The PIN opens the key; the PIN hash itself is not in the pack.
    expect(JSON.stringify(pack)).not.toContain('$argon2id$');
    await expect(openKey(kasir.id, '000000')).rejects.toThrow();
    keys[kasir.id] = await openKey(kasir.id, PIN.kasir);
    keys[kasir2.id] = await openKey(kasir2.id, PIN.kasir2);
    keys[head.id] = await openKey(head.id, PIN.head);
    const t = await prisma.posTerminal.findUniqueOrThrow({ where: { id: ids.terminal } });
    expect(t.queueReported).toBe(3);
    // Same prices → same snapshot version.
    expect((await getPack().expect(200)).body.snapshot.version).toBe(pack.snapshot.version);
  });
});

describe('sync (POS-R17–R22)', () => {
  it('waits for parents: a receipt before its session is RETRY and blocks the rest', async () => {
    state.day = uuidv7();
    state.s1 = uuidv7();
    const b = basket([{ productId: ids.teh, uomCode: 'PCS', qty: '2', discPct: '0' }]);
    const r = await sync([
      envelope(kasir.id, { type: 'SALE', clientId: uuidv7(), sessionId: state.s1, docNo: nextNo(), ...b, payments: [{ method: 'CASH', providerId: null, reference: null, amount: '20000.00' }] }),
      envelope(kasir.id, { type: 'DAY_OPEN', clientId: state.day, businessDate: today }),
    ]).expect(200);
    expect(statuses(r)).toEqual(['RETRY', 'RETRY']);
    state.n = 0;
  });

  it('day, session, receipts (one with the store head PIN, one with a price difference); a replay is a duplicate', async () => {
    const cash = basket([{ productId: ids.teh, uomCode: 'PCS', qty: '2', discPct: '0' }]);
    const disc = basket([{ productId: ids.kopi, uomCode: 'PCS', qty: '1', discPct: '8' }]);
    const qris = basket([{ productId: ids.kopi, uomCode: 'PCS', qty: '1', discPct: '0' }]);
    // The register priced Teh at 4.500 (an older price on screen): kept, and reported.
    const odd = basket([{ productId: ids.teh, uomCode: 'PCS', qty: '1', discPct: '0' }]);
    odd.priced[0] = { ...odd.priced[0]!, listPrice: '4500.00', netPrice: '4500.0000', amount: '4500.00' };
    odd.total = receiptTotals(['4500.00'], pack.tax).total;
    state.oddTotal = odd.total;
    state.sale1 = uuidv7();
    const events = [
      envelope(kasir.id, { type: 'DAY_OPEN', clientId: state.day, businessDate: today }),
      envelope(kasir.id, { type: 'SESSION_OPEN', clientId: state.s1, dayId: state.day, count: { '100000': 3 } }),
      envelope(kasir.id, { type: 'SALE', clientId: state.sale1, sessionId: state.s1, docNo: nextNo(), ...cash, payments: [{ method: 'CASH', providerId: null, reference: null, amount: '50000.00' }] }),
      envelope(kasir.id, { type: 'SALE', clientId: uuidv7(), sessionId: state.s1, docNo: nextNo(), ...disc, payments: [{ method: 'CASH', providerId: null, reference: null, amount: disc.total }] }, { approverId: head.id, kind: 'DISCOUNT', value: '8%' }),
      envelope(kasir.id, { type: 'SALE', clientId: uuidv7(), sessionId: state.s1, docNo: nextNo(), ...qris, payments: [{ method: 'QRIS', providerId: ids.qris, reference: 'RRN-OFF-1', amount: qris.total }] }),
      envelope(kasir.id, { type: 'SALE', clientId: uuidv7(), sessionId: state.s1, docNo: nextNo(), ...odd, payments: [{ method: 'CASH', providerId: null, reference: null, amount: '10000.00' }] }),
    ];
    const r = await sync(events).expect(200);
    expect(statuses(r)).toEqual(['OK', 'OK', 'OK', 'OK', 'OK', 'OK']);
    expect(r.body.results[5].issues).toEqual(['PRICE_DIFF']);
    expect(statuses(await sync(events).expect(200))).toEqual(['DUPLICATE', 'DUPLICATE', 'DUPLICATE', 'DUPLICATE', 'DUPLICATE', 'DUPLICATE']);

    const sales = await prisma.posSale.findMany({ where: { terminalId: ids.terminal }, include: { lines: true }, orderBy: { docNo: 'asc' } });
    expect(sales.map((s) => [s.docNo, s.total.toFixed(2), s.offline])).toEqual([
      [`KO-${RUN}-000001`, cash.total, true],
      [`KO-${RUN}-000002`, disc.total, true],
      [`KO-${RUN}-000003`, qris.total, true],
      [`KO-${RUN}-000004`, odd.total, true],
    ]);
    // 8 % off the 20.000 coffee (store head PIN).
    expect(disc.priced[0]!.amount).toBe('18400.00');
    state.sale1Line = sales[0]!.lines[0]!.id;
    // The register's line ids are kept, so an offline return can name the line before any sync.
    expect(state.sale1Line).toBe(cash.priced[0]!.id);
    const o = await prisma.posOverride.findFirstOrThrow({ where: { terminalId: ids.terminal, kind: 'DISCOUNT' } });
    expect(o).toMatchObject({ approverId: head.id, offline: true, cashierId: kasir.id });
    expect(o.usedAt).not.toBeNull();
    const s = await prisma.posDrawerSession.findUniqueOrThrow({ where: { id: state.s1 } });
    expect(s).toMatchObject({ offline: true, status: 'OPEN', openingFloat: expect.anything() });
    expect((await prisma.posNumberRange.findFirstOrThrow({ where: { terminalId: ids.terminal } })).lastUsed).toBe(4);
  });

  it('refuses a forged signature (a cashier signing as another) and keeps it for the store head', async () => {
    const b = basket([{ productId: ids.teh, uomCode: 'PCS', qty: '1', discPct: '0' }]);
    const r = await sync([envelope(kasir2.id, { type: 'SALE', clientId: uuidv7(), sessionId: state.s1, docNo: nextNo(), ...b, payments: [{ method: 'CASH', providerId: null, reference: null, amount: b.total }] }, undefined, kasir.id)]).expect(200);
    expect(r.body.results[0]).toMatchObject({ status: 'REJECTED', message: 'Tanda tangan kiriman tidak sah' });
  });

  it('a discount PIN that cannot be proven is still recorded — and reported (POS-R21)', async () => {
    const b = basket([{ productId: ids.teh, uomCode: 'PCS', qty: '1', discPct: '10' }]);
    const r = await sync([envelope(kasir.id, { type: 'SALE', clientId: uuidv7(), sessionId: state.s1, docNo: nextNo(), ...b, payments: [{ method: 'CASH', providerId: null, reference: null, amount: b.total }] })]).expect(200);
    expect(r.body.results[0]).toMatchObject({ status: 'OK', issues: ['PIN_INVALID'] });
  });

  it('a number outside the blocks is kept and reported (POS-R20)', async () => {
    const b = basket([{ productId: ids.teh, uomCode: 'PCS', qty: '1', discPct: '0' }]);
    const r = await sync([envelope(kasir.id, { type: 'SALE', clientId: uuidv7(), sessionId: state.s1, docNo: rangeDocNo(`KO-${RUN}`, 9000), ...b, payments: [{ method: 'CASH', providerId: null, reference: null, amount: b.total }] })]).expect(200);
    expect(r.body.results[0]).toMatchObject({ status: 'OK', issues: ['NUMBER_OUT_OF_RANGE'] });
  });

  it('cash drop with the PIN, close; handover to the next cashier who returns more than is left', async () => {
    const r = await sync([
      envelope(kasir.id, { type: 'CASH_MOVE', clientId: uuidv7(), sessionId: state.s1, kind: 'DROP', amount: '100000.00', category: null, notes: null, photo: null }, { approverId: head.id, kind: 'CASH_DROP', value: '100000' }),
      envelope(kasir.id, { type: 'SESSION_CLOSE', clientId: uuidv7(), sessionId: state.s1, count: { '100000': 2, '20000': 1, '10000': 1, '5000': 1, '1000': 1 }, note: null }),
    ]).expect(200);
    expect(statuses(r)).toEqual(['OK', 'OK']);
    const s1 = await prisma.posDrawerSession.findUniqueOrThrow({ where: { id: state.s1 } });
    expect(s1.status).toBe('CLOSED');
    expect(s1.journalId).not.toBeNull();
    const j = await prisma.journalEntry.findUniqueOrThrow({ where: { id: s1.journalId! } });
    expect(j.entryDate.toISOString().slice(0, 10)).toBe(today);

    state.s2 = uuidv7();
    const ret = (qty: string) => ({ type: 'RETURN', clientId: uuidv7(), sessionId: state.s2, docNo: nextNo(), saleId: state.sale1, lines: [{ saleLineId: state.sale1Line, qty, condition: 'GOOD' }], refundMethod: 'CASH', refundProviderId: null, refundReference: null, reason: 'Salah beli', exchange: null });
    const r2 = await sync([
      envelope(kasir2.id, { type: 'SESSION_OPEN', clientId: state.s2, dayId: state.day, count: { '50000': 2 } }),
      envelope(kasir2.id, ret('2')),
      envelope(kasir2.id, ret('1')),
    ]).expect(200);
    expect(statuses(r2)).toEqual(['OK', 'OK', 'OK']);
    expect(r2.body.results[2].issues).toEqual(['RETURN_EXCEEDS']);
    // The receipt line stops at what was sold; the over-return stays on the return itself.
    expect((await prisma.posSaleLine.findUniqueOrThrow({ where: { id: state.sale1Line } })).qtyReturned.toFixed(0)).toBe('2');

    // POS-R21: the store head changed the PIN after the pack was made → the offline approval is doubtful.
    await head.agent.put('/api/v1/me/pin').set('x-csrf-token', head.csrf).send({ currentPassword: PW, pin: '519273', pinConfirm: '519273' }).expect(200);
    const drop = await sync([envelope(kasir2.id, { type: 'CASH_MOVE', clientId: uuidv7(), sessionId: state.s2, kind: 'DROP', amount: '50000.00', category: null, notes: null, photo: null }, { approverId: head.id, kind: 'CASH_DROP', value: '50000' })]).expect(200);
    expect(drop.body.results[0]).toMatchObject({ status: 'OK', issues: ['PIN_INVALID'] });

    const r3 = await sync([
      envelope(kasir2.id, { type: 'SESSION_CLOSE', clientId: uuidv7(), sessionId: state.s2, count: { '50000': 1, '20000': 1, '10000': 1, '5000': 1 }, note: 'Selisih kecil' }),
      envelope(kasir2.id, { type: 'DAY_CLOSE', clientId: uuidv7(), dayId: state.day }),
    ]).expect(200);
    expect(statuses(r3)).toEqual(['OK', 'OK']);
    expect((await prisma.posTerminalDay.findUniqueOrThrow({ where: { id: state.day } })).status).toBe('CLOSED');
  });

  it('an event the server cannot take (a second day on a closed date) is kept for review; its children wait', async () => {
    const day = uuidv7();
    const s = uuidv7();
    const r = await sync([
      envelope(kasir.id, { type: 'DAY_OPEN', clientId: day, businessDate: today }),
      envelope(kasir.id, { type: 'SESSION_OPEN', clientId: s, dayId: day, count: { '100000': 1 } }),
      envelope(kasir.id, { type: 'CASH_MOVE', clientId: uuidv7(), sessionId: s, kind: 'DROP', amount: '50000.00', category: null, notes: null, photo: null }, { approverId: head.id, kind: 'CASH_DROP', value: '50000' }),
    ]).expect(200);
    // The day of this terminal was closed today already → the new day is refused, kept for review; the rest waits.
    expect(statuses(r)).toEqual(['REJECTED', 'RETRY', 'RETRY']);
  });
});

describe('back office & books', () => {
  it('lists "Perlu dicek", resolves with a note; the drawer & card ledgers still match their sub-ledgers', async () => {
    const list = await head.agent.get(`/api/v1/store/sync-issues?branchId=${ids.store}&status=OPEN`).expect(200);
    const kinds = list.body.data.map((x: { kind: string }) => x.kind).sort();
    expect(kinds).toEqual(expect.arrayContaining(['NUMBER_OUT_OF_RANGE', 'PIN_INVALID', 'PRICE_DIFF', 'REJECTED', 'RETURN_EXCEEDS']));
    const diff = list.body.data.find((x: { kind: string }) => x.kind === 'PRICE_DIFF');
    expect(diff).toMatchObject({ terminalValue: state.oddTotal, serverValue: receiptTotals(['5000.00'], pack.tax).total, docNo: `KO-${RUN}-000004`, entityId: expect.any(String) });
    await post(kasir, `/api/v1/store/sync-issues/${diff.id}/resolve`, { note: 'ok' }).expect(403);
    await post(head, `/api/v1/store/sync-issues/${diff.id}/resolve`, { note: 'Label rak belum diganti' }).expect(204);
    await post(head, `/api/v1/store/sync-issues/${diff.id}/resolve`, { note: 'lagi' }).expect(409);
    const sum = await head.agent.get('/api/v1/store/summary').expect(200);
    expect(sum.body.syncIssues).toBeGreaterThanOrEqual(4);
    const t = (await head.agent.get(`/api/v1/store/terminals?branchId=${ids.store}`).expect(200)).body.find((x: { id: string }) => x.id === ids.terminal);
    // The last batch: the refused day leaves its session & cash drop waiting on the device.
    expect(t).toMatchObject({ queueReported: 2, numbersLeft: 492 });
    expect(t.lastSyncAt).not.toBeNull();
    // Offline sessions posted their summary journals: the drawer, card and voucher ledgers still match.
    expect(await gaps()).toEqual(gapsBefore);
  });

  it('a revoked terminal gets nothing more', async () => {
    await post(head, `/api/v1/store/terminals/${ids.terminal}/revoke`).expect(200);
    await getPack().expect(403);
    await sync([envelope(kasir.id, { type: 'DAY_OPEN', clientId: uuidv7(), businessDate: today })]).expect(403);
  });
});
