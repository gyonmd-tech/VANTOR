/** M7 POS kasir (spec m7-pos, ADR-025/026): register, drawer session, money, journals, checklist. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { uuidv7 } from '@vantor/domain-kit';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import type { Actor } from '../src/platform/auth/actor.js';
import { OutboxService } from '../src/platform/outbox/outbox.service.js';
import { InventoryFacade } from '../src/modules/inventory/public/inventory.facade.js';
import { PosFacade } from '../src/modules/pos/public/pos.facade.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let seeded: Awaited<ReturnType<typeof createTestApp>>['seeded'];
type Agent = Awaited<ReturnType<typeof loginAs>> & { id: string };
let admin: Agent;
let head: Agent; // store head (PIN, terminals, verify, deposit)
let kasir: Agent;
let kasir2: Agent; // second cashier (handover)
let other: Agent; // cashier of another store
let fin: Agent; // finance staff (settlement)

const RUN = Date.now().toString(36).toUpperCase().slice(-6);
const PW = 'Rahasia-Uji-12345';
const PIN = '482916';
const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const plusDays = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const ids = { store: '', store2: '', ho: '', wh: '', wh2: '', rak: '', krt: '', teh: '', kopi: '', cust: '', qris: '', bank: '', terminal: '', safe: '' };
let device = '';
const post = (a: Agent, url: string, body?: object) => a.agent.post(url).set('x-csrf-token', a.csrf).send(body ?? {});
const reg = (a: Agent, url: string, body?: object) => a.agent.post(url).set('x-csrf-token', a.csrf).set('x-pos-terminal', ids.terminal).set('x-pos-device', device).send(body ?? {});
const regGet = (a: Agent, url: string) => a.agent.get(url).set('x-pos-terminal', ids.terminal).set('x-pos-device', device);
const flush = async () => {
  while ((await app.get(OutboxService).processBatch()) > 0) {
    /* drain */
  }
};
const adminActor = (): Actor => ({ userId: seeded.adminId, companyId: seeded.companyId, username: 'admin', fullName: 'Admin', roles: ['ADMIN'], roleIds: [], permissions: new Set(), branchIds: [], sessionId: '', requestId: uuidv7(), ip: null });
const stock = async (productId: string, loc: string) => Number((await prisma.stockBalance.findMany({ where: { productId, locationId: loc } })).reduce((s, r) => s + Number(r.qtyOnHand), 0));
async function makeUser(username: string, role: string, branches: string[]): Promise<Agent> {
  const r = await post(admin, '/api/v1/users', { username, fullName: `Uji ${username}`, password: PW, roleIds: [seeded.roleIds[role]!], branchIds: branches }).expect(201);
  return { ...(await loginAs(app, username, PW)), id: r.body.id as string };
}
async function pin(kind: string, value?: string) {
  const r = await reg(kasir, '/api/v1/pos/overrides', { kind, username: `head.${RUN.toLowerCase()}`, pin: PIN, value: value ?? null }).expect(200);
  return r.body.token as string;
}
async function preview(lines: object[], customerId: string | null = null) {
  return (await reg(kasir, '/api/v1/pos/sales/preview', { customerId, lines }).expect(200)).body as { total: string; lines: { promotion: { code: string } | null; amount: string }[] };
}
/** Balance (debit − credit) of a mapped account for one branch. */
/** Company-wide ledger − sub-ledger gap of the three POS checklist items (the test DB keeps older runs). */
async function gaps() {
  const pos = app.get(PosFacade);
  const all = async (key: string) => Number((await prisma.$queryRaw<{ v: string | null }[]>`
    SELECT SUM(l.debit - l.credit)::text AS v FROM accounting.journal_lines l JOIN accounting.account_mappings m ON m.account_id = l.account_id AND m.company_id = l.company_id
    WHERE l.company_id = ${seeded.companyId}::uuid AND m.key = ${key}`)[0]?.v ?? 0);
  const asOf = '2099-12-31';
  // `+ 0` folds -0 into 0 (toEqual tells them apart; a fresh CI database gives -0 here).
  const r = (n: number) => Math.round(n) + 0;
  return {
    drawer: r((await all('DRAWER_CASH')) - Number(await pos.openFloats(prisma, seeded.companyId, asOf))),
    card: r((await all('CARD_RECEIVABLE')) - Number(await pos.cardOutstanding(prisma, seeded.companyId, asOf))),
    voucher: r(-(await all('VOUCHER_LIABILITY')) - Number(await pos.voucherOutstanding(prisma, seeded.companyId, asOf))),
  };
}
let gapsBefore: Awaited<ReturnType<typeof gaps>>;
async function gl(key: string, branchId: string) {
  const r = await prisma.$queryRaw<{ v: string | null }[]>`
    SELECT SUM(l.debit - l.credit)::text AS v FROM accounting.journal_lines l JOIN accounting.account_mappings m ON m.account_id = l.account_id AND m.company_id = l.company_id
    WHERE l.company_id = ${seeded.companyId}::uuid AND m.key = ${key} AND l.branch_id = ${branchId}::uuid`;
  return Number(r[0]?.v ?? 0);
}

beforeAll(async () => {
  ({ app, prisma, seeded } = await createTestApp());
  admin = { ...(await loginAs(app, 'admin', ADMIN_PASSWORD)), id: seeded.adminId };
  ids.ho = seeded.branchByCode['HO']!;
  ids.store = (await post(admin, '/api/v1/branches', { code: `KS${RUN}`, name: 'Toko Uji Kasir', kind: 'STORE', address: 'Jl. Kasir No. 7' }).expect(201)).body.id;
  ids.store2 = (await post(admin, '/api/v1/branches', { code: `KL${RUN}`, name: 'Toko Uji Lain', kind: 'STORE' }).expect(201)).body.id;
  admin = { ...(await loginAs(app, 'admin', ADMIN_PASSWORD)), id: seeded.adminId };
  ids.wh = (await post(admin, '/api/v1/warehouses', { branchId: ids.store, code: `WK${RUN}`, name: 'Gudang Toko Kasir' }).expect(201)).body.id;
  ids.wh2 = (await post(admin, '/api/v1/warehouses', { branchId: ids.store2, code: `WL${RUN}`, name: 'Gudang Toko Lain' }).expect(201)).body.id;
  ids.rak = (await post(admin, `/api/v1/warehouses/${ids.wh}/locations`, { code: 'RAK', name: 'Rak display', type: 'DISPLAY' }).expect(201)).body.id;
  ids.krt = (await post(admin, `/api/v1/warehouses/${ids.wh}/locations`, { code: 'KRT', name: 'Karantina', type: 'QUARANTINE' }).expect(201)).body.id;
  await post(admin, `/api/v1/warehouses/${ids.wh2}/locations`, { code: 'RAK', name: 'Rak display', type: 'DISPLAY' }).expect(201);
  // The store safe: a CASH account of the store (ADR-026 §1).
  ids.safe = (await post(admin, '/api/v1/accounting/cash-accounts', { code: `KS${RUN}`.slice(0, 16), name: 'Brankas Toko Uji', kind: 'CASH', branchId: ids.store }).expect(201)).body.id;
  ids.bank = (await prisma.cashAccount.findFirstOrThrow({ where: { code: 'BCA-OPS' } })).id;

  const categoryId = (await prisma.category.findFirstOrThrow({ where: { code: 'UMUM' } })).id;
  ids.teh = (await post(admin, '/api/v1/products', { code: `TH-${RUN}`, name: 'Teh Botol Uji', categoryId, baseUom: 'PCS' }).expect(201)).body.id;
  ids.kopi = (await post(admin, '/api/v1/products', { code: `KP-${RUN}`, name: 'Kopi Uji', categoryId, baseUom: 'PCS' }).expect(201)).body.id;
  await prisma.productUom.create({ data: { id: uuidv7(), productId: ids.teh, uomCode: 'PAK', factorToBase: 6 } });
  const retail = (await prisma.priceList.findFirstOrThrow({ where: { code: 'RETAIL' } })).id;
  const g1 = (await prisma.priceList.findFirstOrThrow({ where: { code: 'GROSIR-1' } })).id;
  const price = (priceListId: string, productId: string, uomCode: string, p: string) => admin.agent.put('/api/v1/pricing/prices').set('x-csrf-token', admin.csrf).send({ priceListId, productId, uomCode, minQty: '1', price: p, validFrom: today }).expect(200);
  await price(retail, ids.teh, 'PCS', '5000');
  await price(retail, ids.teh, 'PAK', '28000');
  await price(retail, ids.kopi, 'PCS', '20000');
  await price(g1, ids.teh, 'PCS', '4500');
  // Retail promo: Kopi −10% (ADR-021 engine shared with M5).
  await post(admin, '/api/v1/pricing/promotions', { code: `KP10-${RUN}`, name: 'Kopi hemat 10%', kind: 'DISCOUNT', priceListId: retail, productId: ids.kopi, discountPct: '10', validFrom: today, validTo: plusDays(30) }).expect(201);
  const receive = (productId: string, qty: string, cost: string) => prisma.tx((tx) => app.get(InventoryFacade).receive(tx, adminActor(), { warehouseId: ids.wh, locationId: ids.rak, movementType: 'OPENING', sourceType: 'TEST', sourceId: uuidv7(), sourceNo: `OPEN-${RUN}`, lines: [{ productId, qtyBase: qty, unitCost: cost }] }));
  await receive(ids.teh, '200', '3500');
  await receive(ids.kopi, '50', '14000');
  ids.cust = (await post(admin, '/api/v1/partners', { code: `WR-${RUN}`, name: 'Warung Uji Berkah', isCustomer: true, isSupplier: false, customer: { customerClass: 'WARUNG', priceListId: g1, creditLimit: '500000', paymentTermDays: 14 } }).expect(201)).body.id;
  ids.qris = (await prisma.posPaymentProvider.findFirstOrThrow({ where: { code: 'QRIS-BRI' } })).id;

  head = await makeUser(`head.${RUN.toLowerCase()}`, 'STORE_HEAD', [ids.store]);
  kasir = await makeUser(`ksr.${RUN.toLowerCase()}`, 'CASHIER', [ids.store]);
  kasir2 = await makeUser(`ksr2.${RUN.toLowerCase()}`, 'CASHIER', [ids.store]);
  other = await makeUser(`ksrl.${RUN.toLowerCase()}`, 'CASHIER', [ids.store2]);
  fin = await makeUser(`fin.${RUN.toLowerCase()}`, 'FINANCE_STAFF', [ids.ho, ids.store]);
  await head.agent.put('/api/v1/me/pin').set('x-csrf-token', head.csrf).send({ currentPassword: PW, pin: PIN, pinConfirm: PIN }).expect(200);
  gapsBefore = await gaps();
}, 240_000);
afterAll(async () => app?.close());

describe('terminal & device (ADR-025 §3)', () => {
  it('a store head creates a terminal, a cashier activates it with the one-time code', async () => {
    const t = await post(head, '/api/v1/store/terminals', { code: `K1-${RUN}`, name: 'Kasir 1', warehouseId: ids.wh, receiptWidth: 58 }).expect(201);
    ids.terminal = t.body.id;
    expect(t.body).toMatchObject({ location: { code: 'RAK' }, activated: false });
    await post(kasir, '/api/v1/store/terminals', { code: `X-${RUN}`, name: 'x', warehouseId: ids.wh }).expect(403);
    const code = (await post(head, `/api/v1/store/terminals/${ids.terminal}/activation`).expect(200)).body.activationCode as string;
    await post(kasir, '/api/v1/pos/activate', { terminalCode: `K1-${RUN}`, activationCode: 'ZZZZZZZZ' }).expect(422);
    await post(other, '/api/v1/pos/activate', { terminalCode: `K1-${RUN}`, activationCode: code }).expect(403);
    const a = await post(kasir, '/api/v1/pos/activate', { terminalCode: `K1-${RUN}`, activationCode: code }).expect(200);
    device = a.body.token;
    expect(a.body.terminal.activated).toBe(true);
    // The code is spent.
    await post(kasir2, '/api/v1/pos/activate', { terminalCode: `K1-${RUN}`, activationCode: code }).expect(422);
    await kasir.agent.get('/api/v1/pos/context').set('x-pos-terminal', ids.terminal).set('x-pos-device', 'salah').expect(403);
    const ctx = await regGet(kasir, '/api/v1/pos/context').expect(200);
    expect(ctx.body).toMatchObject({ day: null, session: null, limits: { maxDiscountCashier: 5, maxDiscountHead: 10 } });
  });

  it('opens the day and a drawer session with the counted float (journal: drawer ← safe)', async () => {
    await reg(kasir, '/api/v1/pos/sessions/open', { clientId: uuidv7(), count: { '100000': 5 } }).expect(409);
    await reg(kasir, '/api/v1/pos/days/open', { clientId: uuidv7() }).expect(200);
    const c = await reg(kasir, '/api/v1/pos/sessions/open', { clientId: uuidv7(), count: { '100000': 4, '50000': 2 } }).expect(200);
    expect(c.body.session).toMatchObject({ status: 'OPEN', openingFloat: '500000.00', expectedCash: '500000.00' });
    expect(await gl('DRAWER_CASH', ids.store)).toBe(500000);
    // POS-R01: one open session per terminal.
    await reg(kasir2, '/api/v1/pos/sessions/open', { clientId: uuidv7(), count: {} }).expect(409);
  });
});

describe('sales (POS-R03/R08/R10/R16)', () => {
  let saleId = '';
  let saleNo = '';
  it('prices & promo come from the server; the catalog is cached', async () => {
    const cat = await regGet(kasir, '/api/v1/pos/catalog').expect(200);
    const teh = (cat.body as { productId: string; uoms: { code: string; price: string | null }[] }[]).find((p) => p.productId === ids.teh)!;
    expect(teh.uoms).toEqual(expect.arrayContaining([{ code: 'PCS', factor: '1', price: '5000.00' }, { code: 'PAK', factor: '6', price: '28000.00' }]));
    const p = await preview([{ productId: ids.kopi, uomCode: 'PCS', qty: '2' }, { productId: ids.teh, uomCode: 'PCS', qty: '3' }]);
    expect(p.lines[0]).toMatchObject({ promotion: { code: `KP10-${RUN}` }, amount: '36000.00' });
    // 36.000 + 15.000 = 51.000 + VAT 11% = 56.610
    expect(p.total).toBe('56610.00');
  });

  it('a discount above 5% needs the store head PIN; wrong PIN counts down', async () => {
    const lines = [{ productId: ids.teh, uomCode: 'PAK', qty: '2', discPct: '8' }, { productId: ids.kopi, uomCode: 'PCS', qty: '1' }];
    const p = await preview(lines);
    const body = { clientId: uuidv7(), lines, payments: [{ method: 'CASH', amount: '50000' }, { method: 'QRIS', providerId: ids.qris, reference: 'RRN-001', amount: '50000' }], expectedTotal: p.total };
    expect((await reg(kasir, '/api/v1/pos/sales', body).expect(422)).body.code).toBe('POS_OVERRIDE_REQUIRED');
    const bad = await reg(kasir, '/api/v1/pos/overrides', { kind: 'DISCOUNT', username: `head.${RUN.toLowerCase()}`, pin: '111111' }).expect(422);
    expect(bad.body.detail).toMatch(/sisa 4/);
    const token = await pin('DISCOUNT', '8%');
    const r = await reg(kasir, '/api/v1/pos/sales', { ...body, lines: lines.map((l) => (l.discPct ? { ...l, overrideToken: token } : l)) }).expect(201);
    saleId = r.body.id;
    saleNo = r.body.docNo;
    // 2 PAK × 28.000 × 0,92 = 51.520 + kopi 18.000 = 69.520 + VAT = 77.167,20 → change from cash only.
    expect(r.body).toMatchObject({ total: '77167.20', changeAmount: '22832.80', receiptWidth: 58 });
    expect(r.body.payments).toEqual(expect.arrayContaining([expect.objectContaining({ method: 'QRIS', provider: 'QRIS BRI' })]));
    expect(await stock(ids.teh, ids.rak)).toBe(188);
    // POS-R04: the same receipt again answers with the stored one.
    const again = await reg(kasir, '/api/v1/pos/sales', { ...body, lines: lines.map((l) => (l.discPct ? { ...l, overrideToken: token } : l)) }).expect(201);
    expect(again.body.docNo).toBe(saleNo);
    expect(await stock(ids.teh, ids.rak)).toBe(188);
  });

  it('refuses a changed total, card overpay, and another store’s device', async () => {
    const lines = [{ productId: ids.teh, uomCode: 'PCS', qty: '1' }];
    expect((await reg(kasir, '/api/v1/pos/sales', { clientId: uuidv7(), lines, payments: [{ method: 'CASH', amount: '10000' }], expectedTotal: '4000' }).expect(409)).body.code).toBe('POS_PRICE_CONFLICT');
    await reg(kasir, '/api/v1/pos/sales', { clientId: uuidv7(), lines, payments: [{ method: 'QRIS', providerId: ids.qris, reference: 'RRN-X', amount: '10000' }], expectedTotal: '5550' }).expect(422);
    await other.agent.get('/api/v1/pos/context').set('x-pos-terminal', ids.terminal).set('x-pos-device', device).expect(403);
  });

  it('bon for a wholesale customer: within the limit, PIN above it, refused beyond', async () => {
    const lines = (qty: string) => [{ productId: ids.teh, uomCode: 'PCS', qty }];
    const p = await preview(lines('40'), ids.cust);
    expect(p.total).toBe('199800.00'); // 40 × 4.500 + 11%
    const ok = await reg(kasir, '/api/v1/pos/sales', { clientId: uuidv7(), customerId: ids.cust, lines: lines('40'), payments: [{ method: 'CASH', amount: '50000' }], credit: true, expectedTotal: p.total }).expect(201);
    expect(ok.body).toMatchObject({ creditAmount: '149800.00', customer: { code: `WR-${RUN}` } });
    expect((await prisma.arItem.findFirstOrThrow({ where: { sourceId: ok.body.id } })).amount.toFixed(2)).toBe('149800.00');
    // No customer → no bon.
    await reg(kasir, '/api/v1/pos/sales', { clientId: uuidv7(), lines: lines('1'), payments: [], credit: true, expectedTotal: '5550' }).expect(422);
    // 149.800 + 399.600 = 549.400 > 500.000 (≤ +10%) → PIN.
    const p2 = await preview(lines('80'), ids.cust);
    const big = { clientId: uuidv7(), customerId: ids.cust, lines: lines('80'), payments: [], credit: true, expectedTotal: p2.total };
    expect((await reg(kasir, '/api/v1/pos/sales', big).expect(422)).body.code).toBe('POS_OVERRIDE_REQUIRED');
    await reg(kasir, '/api/v1/pos/sales', { ...big, creditOverrideToken: await pin('CREDIT_LIMIT') }).expect(201);
    const p3 = await preview(lines('10'), ids.cust);
    expect((await reg(kasir, '/api/v1/pos/sales', { clientId: uuidv7(), customerId: ids.cust, lines: lines('10'), payments: [], credit: true, expectedTotal: p3.total }).expect(422)).body.code).toBe('POS_CREDIT_LIMIT');
  });

  it('returns: good to the rack, damaged to quarantine, refund as a voucher; voucher then pays', async () => {
    const sale = (await regGet(kasir, `/api/v1/pos/sales/by-no/${saleNo}`).expect(200)).body;
    const pak = sale.lines.find((l: { productId: string }) => l.productId === ids.teh);
    const kopi = sale.lines.find((l: { productId: string }) => l.productId === ids.kopi);
    await reg(kasir, '/api/v1/pos/returns', { clientId: uuidv7(), saleId, lines: [{ saleLineId: pak.id, qty: '3', condition: 'GOOD' }], refundMethod: 'CASH', reason: 'Kebanyakan' }).expect(422);
    const r = await reg(kasir, '/api/v1/pos/returns', { clientId: uuidv7(), saleId, lines: [{ saleLineId: pak.id, qty: '1', condition: 'GOOD' }, { saleLineId: kopi.id, qty: '1', condition: 'DAMAGED' }], refundMethod: 'VOUCHER', reason: 'Kemasan penyok', overrideToken: null }).expect(201);
    // 25.760 + 18.000 = 43.760 + VAT = 48.573,60
    expect(r.body).toMatchObject({ total: '48573.60', refundMethod: 'VOUCHER', voucher: { amount: '48573.60' } });
    expect(await stock(ids.teh, ids.rak)).toBe(188 - 40 - 80 + 6);
    expect(await stock(ids.kopi, ids.krt)).toBe(1);
    const code = r.body.voucher.code as string;
    const p = await preview([{ productId: ids.kopi, uomCode: 'PCS', qty: '1' }]);
    const v = await reg(kasir, '/api/v1/pos/sales', { clientId: uuidv7(), lines: [{ productId: ids.kopi, uomCode: 'PCS', qty: '1' }], payments: [{ method: 'VOUCHER', voucherCode: code, amount: p.total }], expectedTotal: p.total }).expect(201);
    expect(v.body.payments[0]).toMatchObject({ method: 'VOUCHER', voucherCode: code });
    expect((await regGet(kasir, `/api/v1/pos/vouchers/${code}`).expect(200)).body.balance).toBe('28593.60');
  });

  it('a return ≥ Rp 100.000 needs a PIN; exchange pays the new goods with the return value', async () => {
    const lines = [{ productId: ids.teh, uomCode: 'PAK', qty: '4' }];
    const p = await preview(lines);
    const s = (await reg(kasir, '/api/v1/pos/sales', { clientId: uuidv7(), lines, payments: [{ method: 'CASH', amount: p.total }], expectedTotal: p.total }).expect(201)).body;
    const line = s.lines[0].id;
    const body = { clientId: uuidv7(), saleId: s.id, lines: [{ saleLineId: line, qty: '4', condition: 'GOOD' }], refundMethod: 'CASH', reason: 'Salah rasa' };
    // Exchange: 4 PAK teh back (124.320) for 5 kopi (90.000 + VAT = 99.900) → 24.420 cash back.
    const ex = { productId: ids.kopi, uomCode: 'PCS', qty: '5' };
    const pe = await preview([ex]);
    expect((await reg(kasir, '/api/v1/pos/returns', { ...body, exchange: { lines: [ex], payments: [], expectedTotal: pe.total } }).expect(422)).body.code).toBe('POS_OVERRIDE_REQUIRED');
    const r = await reg(kasir, '/api/v1/pos/returns', { ...body, overrideToken: await pin('RETURN'), exchange: { lines: [ex], payments: [], expectedTotal: pe.total } }).expect(201);
    expect(r.body).toMatchObject({ total: '124320.00', refundMethod: 'EXCHANGE', refundAmount: '24420.00', exchangeSale: { total: '99900.00', payments: [{ method: 'EXCHANGE', amount: '99900.00' }] } });
  });
});

describe('cash, close & journal (POS-R05/R13/R14, ADR-026)', () => {
  it('cash drop & petty cash need the PIN; petty needs a photo', async () => {
    await reg(kasir, '/api/v1/pos/cash-moves', { clientId: uuidv7(), kind: 'DROP', amount: '300000' }).expect(422);
    const d = await reg(kasir, '/api/v1/pos/cash-moves', { clientId: uuidv7(), kind: 'DROP', amount: '300000', overrideToken: await pin('CASH_DROP') }).expect(200);
    expect(d.body.move).toMatchObject({ kind: 'DROP', approver: `Uji head.${RUN.toLowerCase()}` });
    await reg(kasir, '/api/v1/pos/cash-moves', { clientId: uuidv7(), kind: 'PETTY', amount: '15000', category: 'SUPPLIES' }).expect(400);
    const jpeg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70]).toString('base64')}`;
    await reg(kasir, '/api/v1/pos/cash-moves', { clientId: uuidv7(), kind: 'PETTY', amount: '15000', category: 'SUPPLIES', notes: 'Galon', photo: jpeg, overrideToken: await pin('PETTY_CASH') }).expect(200);
  });

  it('closing: variance above the limit needs a note; the summary journal balances and empties the drawer', async () => {
    const x = (await regGet(kasir, '/api/v1/pos/sessions/current').expect(200)).body;
    const expected = Number(x.expectedCash);
    // Count 60.000 short (one 50k + one 10k note fewer than expected, in denominations).
    const counted = expected - 60000;
    const count: Record<string, number> = {};
    let left = counted;
    for (const d of [100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100]) {
      const n = Math.floor(left / d);
      if (n > 0) count[String(d)] = n;
      left -= n * d;
    }
    // Totals with VAT carry cents; the drawer can only hold whole notes & coins (≥ Rp 100).
    expect(left).toBeLessThan(100);
    const err = await reg(kasir, '/api/v1/pos/sessions/close', { count }).expect(422);
    expect(err.body.code).toBe('POS_VARIANCE_NOTE_REQUIRED');
    const s = (await reg(kasir, '/api/v1/pos/sessions/close', { count, note: 'Uang kembalian salah hitung' }).expect(200)).body;
    expect(s).toMatchObject({ status: 'CLOSED', needsVerify: true });
    expect(Number(s.variance)).toBeCloseTo(counted - expected - left, 2);
    const j = await prisma.journalEntry.findFirstOrThrow({ where: { id: s.journal.id }, include: { lines: true } });
    const dr = j.lines.reduce((a, l) => a + Number(l.debit), 0);
    const cr = j.lines.reduce((a, l) => a + Number(l.credit), 0);
    expect(dr).toBeCloseTo(cr, 2);
    expect(await gl('DRAWER_CASH', ids.store)).toBeCloseTo(0, 2);
    // Stock journals of POS/PRN movements are skipped — cost comes with the summary.
    await flush();
    expect(await gl('COGS', ids.store)).toBeGreaterThan(0);
    // POS-R05: the store head verifies.
    await post(kasir, `/api/v1/store/sessions/${s.id}/verify`, { note: 'ok' }).expect(403);
    expect((await post(head, `/api/v1/store/sessions/${s.id}/verify`, { note: 'Sudah dicek CCTV' }).expect(200)).body.status).toBe('VERIFIED');
  });

  it('handover: the next cashier opens; the day closes with a Z report', async () => {
    const c = await reg(kasir2, '/api/v1/pos/sessions/open', { clientId: uuidv7(), count: { '50000': 4 } }).expect(200);
    expect(c.body.session.cashier.fullName).toBe(`Uji ksr2.${RUN.toLowerCase()}`);
    await reg(kasir2, '/api/v1/pos/days/close').expect(409);
    // The cashier's PC "breaks": the store head force-closes the session (note required, needs verification).
    const sid = c.body.session.id as string;
    await post(head, `/api/v1/store/sessions/${sid}/close`, { count: { '50000': 4 } }).expect(422);
    const fc = (await post(head, `/api/v1/store/sessions/${sid}/close`, { count: { '50000': 4 }, note: 'PC kasir mati' }).expect(200)).body;
    expect(fc).toMatchObject({ status: 'CLOSED', needsVerify: true, variance: '0.00' });
    await post(kasir, `/api/v1/store/sessions/${sid}/close`, { count: {}, note: 'x' }).expect(403);
    const z = (await reg(kasir2, '/api/v1/pos/days/close').expect(200)).body;
    expect(z.sessions).toHaveLength(2);
    expect(z.totals.sales).toBeGreaterThanOrEqual(6);
  });
});

describe('store money & checklist (ADR-026 §5–7)', () => {
  it('QRIS settlement: MDR from the rate, the receivable clears', async () => {
    const pv = (await fin.agent.get('/api/v1/store/settlements/preview').query({ providerId: ids.qris, dateFrom: today, dateTo: today }).expect(200)).body;
    expect(Number(pv.grossAmount)).toBeGreaterThanOrEqual(50000);
    const s = await post(fin, '/api/v1/store/settlements', { providerId: ids.qris, dateFrom: today, dateTo: today, bankCashAccountId: ids.bank, settleDate: today, receivedAmount: pv.expectedNet }).expect(201);
    expect(s.body).toMatchObject({ mdrAmount: pv.mdrAmount, difference: '0.00' });
    await post(fin, '/api/v1/store/settlements', { providerId: ids.qris, dateFrom: today, dateTo: today, bankCashAccountId: ids.bank, settleDate: today, receivedAmount: '1' }).expect(422);
  });

  it('store deposit from the safe to the bank', async () => {
    const safe = (await head.agent.get('/api/v1/store/safe').query({ branchId: ids.store }).expect(200)).body;
    expect(Number(safe.balance)).toBeGreaterThan(0);
    await post(head, '/api/v1/store/deposits', { branchId: ids.store, bankCashAccountId: ids.bank, depositDate: today, amountTaken: '300000', amountReceived: '295000' }).expect(400);
    const d = await post(head, '/api/v1/store/deposits', { branchId: ids.store, bankCashAccountId: ids.bank, depositDate: today, amountTaken: '300000', amountReceived: '295000', reason: 'Uang palsu 5 rb ditolak bank' }).expect(201);
    expect(d.body).toMatchObject({ difference: '-5000.00' });
  });

  it('reports & close checklist: drawer, card receivable and vouchers reconcile', async () => {
    const rep = (await head.agent.get('/api/v1/store/reports/sales').query({ branchId: ids.store, from: today, to: today }).expect(200)).body;
    expect(rep.totals.sales).toBeGreaterThanOrEqual(6);
    expect(rep.byCashier.length).toBeGreaterThanOrEqual(1);
    const sum = (await head.agent.get('/api/v1/store/summary').expect(200)).body;
    expect(sum.transactions).toBeGreaterThanOrEqual(6);
    const ym = today.slice(0, 7).split('-');
    const cl = (await admin.agent.get('/api/v1/accounting/periods/checklist').query({ year: Number(ym[0]), month: Number(ym[1]) }).expect(200)).body as { items: { key: string; ok: boolean; detail: string }[] };
    for (const k of ['posSessions', 'drawerCash', 'cardReceivable', 'vouchers']) expect(cl.items.some((i) => i.key === k)).toBe(true);
    // Everything this run did (floats, sales, returns, vouchers, settlement) kept ledger = sub-ledger.
    expect(await gaps()).toEqual(gapsBefore);
  });

  it('a revoked terminal stops at once', async () => {
    await post(head, `/api/v1/store/terminals/${ids.terminal}/revoke`).expect(200);
    await regGet(kasir, '/api/v1/pos/context').expect(403);
  });
});
