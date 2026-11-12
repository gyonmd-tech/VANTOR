import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { uuidv7 } from '@vantor/domain-kit';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import type { Actor } from '../src/platform/auth/actor.js';
import { OutboxService } from '../src/platform/outbox/outbox.service.js';
import { InventoryFacade } from '../src/modules/inventory/public/inventory.facade.js';
import { ReplayService } from '../src/modules/accounting/application/replay.service.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let seeded: Awaited<ReturnType<typeof createTestApp>>['seeded'];
type Agent = Awaited<ReturnType<typeof loginAs>>;
let admin: Agent;
let sm: Agent; // salesman (own customer)
let sm2: Agent; // another salesman
let sa: Agent; // sales admin
let mgr: Agent; // sales manager
let gh: Agent; // warehouse head (deliveries, return receipt)
let fs: Agent; // finance staff (receipts, deposits, giro)

const RUN = Date.now().toString(36).toUpperCase().slice(-6);
const PW = 'Rahasia-Uji-12345';
const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const plusDays = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const post = (a: Agent, url: string, body?: object) => a.agent.post(url).set('x-csrf-token', a.csrf).send(body ?? {});
const ids = { branch: '', ho: '', wh: '', stg: '', a01: '', krt: '', bat: '', customer: '', smId: '', bca: '' };
const flush = async () => {
  while ((await app.get(OutboxService).processBatch()) > 0) {
    /* drain */
  }
};
const adminActor = (): Actor => ({ userId: seeded.adminId, companyId: seeded.companyId, username: 'admin', fullName: 'Admin', roles: ['ADMIN'], roleIds: [], permissions: new Set(), branchIds: [], sessionId: '', requestId: uuidv7(), ip: null });
const balance = async (productId: string, loc: string) => {
  const rows = await prisma.stockBalance.findMany({ where: { productId, locationId: loc } });
  return { onHand: rows.reduce((s, r) => s + Number(r.qtyOnHand), 0), reserved: rows.reduce((s, r) => s + Number(r.qtyReserved), 0) };
};
async function makeUser(username: string, role: string) {
  const r = await post(admin, '/api/v1/users', { username, fullName: `Uji ${username}`, password: PW, roleIds: [seeded.roleIds[role]!], branchIds: [ids.branch, ids.ho] }).expect(201);
  return { ...(await loginAs(app, username, PW)), id: r.body.id as string };
}
async function decide(docType: string, docId: string, by: Agent) {
  const req = await prisma.approvalRequest.findFirstOrThrow({ where: { docType, docId, status: 'PENDING' } });
  await post(by, `/api/v1/approvals/${req.id}/decide`, { decision: 'APPROVE' }).expect(200);
  await flush();
}

beforeAll(async () => {
  ({ app, prisma, seeded } = await createTestApp());
  admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
  ids.ho = seeded.branchByCode['HO']!;
  ids.branch = (await post(admin, '/api/v1/branches', { code: `SA${RUN}`, name: 'DC Uji Penjualan', kind: 'WAREHOUSE' }).expect(201)).body.id;
  await prisma.userBranchAccess.createMany({ data: [{ userId: seeded.adminId, branchId: ids.branch }], skipDuplicates: true });
  admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
  ids.wh = (await post(admin, '/api/v1/warehouses', { branchId: ids.branch, code: `WS${RUN}`, name: 'Gudang Uji Penjualan' }).expect(201)).body.id;
  for (const [code, type, key] of [['STG', 'STAGING', 'stg'], ['A-01', 'STORAGE', 'a01'], ['KRT', 'QUARANTINE', 'krt']] as const) {
    ids[key] = (await post(admin, `/api/v1/warehouses/${ids.wh}/locations`, { code, name: code, type }).expect(201)).body.id;
  }
  const categoryId = (await prisma.category.findFirstOrThrow({ where: { code: 'UMUM' } })).id;
  ids.bat = (await post(admin, '/api/v1/products', { code: `SB-${RUN}`, name: 'Teh Kotak Uji', categoryId, baseUom: 'PCS', trackBatch: true }).expect(201)).body.id;
  await prisma.productUom.create({ data: { id: uuidv7(), productId: ids.bat, uomCode: 'DUS', factorToBase: 12 } });
  // 20 DUS in stock at Rp 3.000/PCS.
  await prisma.tx((tx) => app.get(InventoryFacade).receive(tx, adminActor(), { warehouseId: ids.wh, locationId: ids.a01, movementType: 'OPENING', sourceType: 'TEST', sourceId: uuidv7(), sourceNo: `OPEN-${RUN}`, lines: [{ productId: ids.bat, qtyBase: '240', unitCost: '3000', batchNo: `B${RUN}`, expiryDate: plusDays(200) }] }));
  // GROSIR-2: 50.000/DUS, 48.000/DUS from 10 DUS.
  const g2 = (await prisma.priceList.findFirstOrThrow({ where: { code: 'GROSIR-2' } })).id;
  for (const [minQty, price] of [['1', '50000'], ['10', '48000']]) {
    await admin.agent.put('/api/v1/pricing/prices').set('x-csrf-token', admin.csrf).send({ priceListId: g2, productId: ids.bat, uomCode: 'DUS', minQty, price, validFrom: today }).expect(200);
  }
  sm = await makeUser(`sm.${RUN}`.toLowerCase(), 'SALESMAN');
  ids.smId = (sm as unknown as { id: string }).id;
  sm2 = await makeUser(`smb.${RUN}`.toLowerCase(), 'SALESMAN');
  sa = await makeUser(`sa.${RUN}`.toLowerCase(), 'SALES_ADMIN');
  mgr = await makeUser(`mgr.${RUN}`.toLowerCase(), 'SALES_MANAGER');
  gh = await makeUser(`sgh.${RUN}`.toLowerCase(), 'WAREHOUSE_HEAD');
  fs = await makeUser(`sfs.${RUN}`.toLowerCase(), 'FINANCE_STAFF');
  ids.customer = (
    await post(admin, '/api/v1/partners', { code: `CUS-${RUN}`, name: 'Agen Uji Makmur', isCustomer: true, isSupplier: false, customer: { customerClass: 'AGEN', priceListId: g2, creditLimit: '500000', paymentTermDays: 30, salesmanId: ids.smId } }).expect(201)
  ).body.id;
  ids.bca = (await prisma.cashAccount.findFirstOrThrow({ where: { code: 'BCA-OPS' } })).id;
  await post(mgr, '/api/v1/pricing/promotions', { code: `B10-${RUN}`, name: 'Beli 10 gratis 1', kind: 'BONUS', productId: ids.bat, buyQty: '10', buyUom: 'DUS', freeQty: '1', freeUom: 'DUS', validFrom: today, validTo: plusDays(30) }).expect(201);
  await flush();
}, 180_000);

afterAll(async () => {
  await app?.close();
});

let so: { id: string; version: number; lines: { id: string; isBonus: boolean; netPrice: string }[] };
let invoiceId = '';
let invoiceTotal = '';

describe('sales order: harga, promo, kredit, reservasi', () => {
  it('preview: harga minimum 10 DUS + baris bonus', async () => {
    const p = await post(sm, '/api/v1/sales/orders/preview', { customerId: ids.customer, warehouseId: ids.wh, orderDate: today, lines: [{ productId: ids.bat, uomCode: 'DUS', qty: '12', discPct: '3' }] }).expect(200);
    expect(p.body.lines.map((l: { listPrice: string; netPrice: string; isBonus: boolean; qty: string }) => [l.listPrice, l.netPrice, l.isBonus, l.qty])).toEqual([
      ['48000.00', '46560.0000', false, '12.0000'],
      ['50000.00', '0.0000', true, '1.0000'], // a free unit is valued at the 1-DUS price
    ]);
    expect(p.body.approvalReasons.map((r: { code: string }) => r.code)).toEqual(['CREDIT_LIMIT', 'DISCOUNT']);
  });

  it('salesman: diskon 3% + lewat limit → satu approval; disetujui → terkonfirmasi & stok dipesan', async () => {
    const c = await post(sm, '/api/v1/sales/orders', { customerId: ids.customer, warehouseId: ids.wh, orderDate: today, lines: [{ productId: ids.bat, uomCode: 'DUS', qty: '12', discPct: '3' }] }).expect(201);
    expect(c.body.salesman.id).toBe(ids.smId);
    await sm2.agent.get(`/api/v1/sales/orders/${c.body.id}`).expect(403);
    const s = await post(sm, `/api/v1/sales/orders/${c.body.id}/submit`, { version: c.body.version }).expect(200);
    expect(s.body.status).toBe('PENDING_APPROVAL');
    expect(s.body.approvalReasons).toHaveLength(2);
    await decide('SO', c.body.id, mgr);
    so = (await sa.agent.get(`/api/v1/sales/orders/${c.body.id}`).expect(200)).body;
    expect((so as unknown as { status: string }).status).toBe('CONFIRMED');
    expect(await balance(ids.bat, ids.a01)).toEqual({ onHand: 240, reserved: 156 }); // 13 DUS
    // Reserved stock cannot be taken by other documents (ADR-019).
    await expect(
      prisma.tx((tx) => app.get(InventoryFacade).issue(tx, adminActor(), { warehouseId: ids.wh, movementType: 'ADJ', sourceType: 'TEST', sourceId: uuidv7(), sourceNo: 'X', lines: [{ productId: ids.bat, qtyBase: '100' }] })),
    ).rejects.toMatchObject({ code: 'INV_INSUFFICIENT_STOCK' });
  });
});

describe('surat jalan → faktur (ADR-019)', () => {
  it('berangkat 10 + bonus 1; diterima 9 + 1, 1 DUS ditolak kembali ke staging; faktur 9 DUS', async () => {
    const main = so.lines.find((l) => !l.isBonus)!;
    const bonus = so.lines.find((l) => l.isBonus)!;
    await post(gh, '/api/v1/sales/deliveries', { orderId: so.id, deliveryDate: today, lines: [{ orderLineId: main.id, qty: '13' }] }).expect(422);
    const d = await post(gh, '/api/v1/sales/deliveries', { orderId: so.id, deliveryDate: today, lines: [{ orderLineId: main.id, qty: '10' }, { orderLineId: bonus.id, qty: '1' }] }).expect(201);
    // M6 (DST-R03): a delivery departs only after its pick list is done (rack → STAGING).
    const early = await post(gh, `/api/v1/sales/deliveries/${d.body.id}/depart`).expect(422);
    expect(early.body.code).toBe('SAL_DELIVERY_NOT_PICKED');
    const pl = await post(gh, '/api/v1/distribution/pick-lists', { warehouseId: ids.wh, deliveryIds: [d.body.id] }).expect(201);
    for (const l of pl.body.lines as { id: string }[]) await post(gh, `/api/v1/distribution/pick-lists/${pl.body.id}/lines/${l.id}/pick`).expect(200);
    expect(await balance(ids.bat, ids.stg)).toEqual({ onHand: 132, reserved: 132 });
    const dep = await post(gh, `/api/v1/sales/deliveries/${d.body.id}/depart`).expect(200);
    expect(dep.body.status).toBe('IN_TRANSIT');
    expect(await balance(ids.bat, ids.stg)).toEqual({ onHand: 0, reserved: 0 });
    expect(await balance(ids.bat, ids.a01)).toEqual({ onHand: 108, reserved: 24 });
    const conf = await post(gh, `/api/v1/sales/deliveries/${d.body.id}/confirm`, {
      receiverName: 'Pak Budi',
      lines: [
        { deliveryLineId: dep.body.lines[0].id, qtyAccepted: '9' },
        { deliveryLineId: dep.body.lines[1].id, qtyAccepted: '1' },
      ],
    }).expect(200);
    expect(conf.body.status).toBe('PARTIAL');
    expect((await balance(ids.bat, ids.stg)).onHand).toBe(12);
    invoiceId = conf.body.invoice.id;
    const inv = (await sa.agent.get(`/api/v1/sales/invoices/${invoiceId}`).expect(200)).body;
    expect([inv.subtotal, inv.vatAmount, inv.total, inv.dueDate]).toEqual(['419040.00', '46094.40', '465134.40', plusDays(30)]);
    invoiceTotal = inv.total;
    await flush();
    const j = await prisma.journalEntry.findFirstOrThrow({ where: { sourceId: invoiceId }, include: { lines: true } });
    expect(j.sourceType).toBe('SALES_INVOICE');
    // Goods out at cost: 11 DUS × 12 × 3.000 out, 1 DUS back → HPP 360.000.
    const cogs = await prisma.journalLine.aggregate({ where: { entry: { sourceId: d.body.id } }, _sum: { debit: true } });
    expect(Number(cogs._sum.debit)).toBe(396000 + 36000);
  });
});

describe('penagihan (ADR-020)', () => {
  it('salesman menagih tunai di lapangan; kantor menerima giro & mencairkannya', async () => {
    await post(sm, '/api/v1/sales/receipts', { customerId: ids.customer, method: 'CASH', receiptDate: today, amount: '1', cashAccountId: ids.bca }).expect(403);
    const field = await post(sm, '/api/v1/sales/collections', { customerId: ids.customer, method: 'CASH', receiptDate: today, amount: '200000' }).expect(201);
    expect(field.body.collector.id).toBe(ids.smId);
    expect(field.body.cashAccount.code).toMatch(/^SLS-/);
    const over = await post(fs, '/api/v1/sales/receipts', { customerId: ids.customer, method: 'TRANSFER', cashAccountId: ids.bca, receiptDate: today, amount: '999999' }).expect(422);
    expect(over.body.code).toBe('SAL_OVERPAYMENT');
    const rest = (Number(invoiceTotal) - 200000).toFixed(2);
    const giro = await post(fs, '/api/v1/sales/receipts', { customerId: ids.customer, method: 'GIRO', receiptDate: today, amount: rest, giroNo: `GR-${RUN}`, giroBank: 'BRI', giroDueDate: plusDays(14) }).expect(201);
    expect(giro.body.cashAccount.code).toBe('GIRO');
    const ar = (await fs.agent.get('/api/v1/sales/ar').query({ customerId: ids.customer, status: 'ALL' }).expect(200)).body.data;
    expect(ar[0]).toMatchObject({ status: 'PAID', outstanding: '0.00' });
    const open = (await fs.agent.get('/api/v1/sales/receipts').query({ giroOpen: 'true', q: `GR-${RUN}` }).expect(200)).body.data;
    expect(open).toHaveLength(1);
    await post(fs, `/api/v1/sales/receipts/${giro.body.id}/clear-giro`, { cashAccountId: ids.bca, date: today }).expect(200);
    await post(fs, `/api/v1/sales/receipts/${giro.body.id}/clear-giro`, { cashAccountId: ids.bca, date: today }).expect(409);
  });

  it('setoran salesman kurang Rp 10.000 wajib alasan → selisih kas', async () => {
    const bal = (await fs.agent.get('/api/v1/sales/collector-balances').expect(200)).body as { salesman: { id: string }; cash: string }[];
    expect(bal.find((b) => b.salesman.id === ids.smId)?.cash).toBe('200000.00');
    const recs = (await fs.agent.get('/api/v1/sales/receipts').query({ collectorId: ids.smId, undeposited: 'true' }).expect(200)).body.data as { id: string }[];
    const kas = (await prisma.cashAccount.findFirstOrThrow({ where: { code: 'KAS-HO' } })).id;
    const noReason = await post(fs, '/api/v1/sales/deposits', { salesmanId: ids.smId, cashAccountId: kas, depositDate: today, receivedCash: '190000', receiptIds: recs.map((r) => r.id) }).expect(422);
    expect(noReason.body.code).toBe('SAL_DEPOSIT_REASON_REQUIRED');
    const dep = await post(fs, '/api/v1/sales/deposits', { salesmanId: ids.smId, cashAccountId: kas, depositDate: today, receivedCash: '190000', reason: 'Uang kembalian kurang', receiptIds: recs.map((r) => r.id) }).expect(201);
    expect(dep.body.shortage).toBe('10000.00');
    const j = await prisma.journalEntry.findFirstOrThrow({ where: { sourceId: dep.body.id }, include: { lines: true } });
    expect(j.lines.map((l) => Number(l.debit)).sort((a, b) => a - b)).toEqual([0, 10000, 190000]);
  });
});

describe('retur penjualan (Q4 B)', () => {
  it('diajukan → disetujui → gudang terima rusak → karantina + saldo kredit pelanggan', async () => {
    const inv = (await sa.agent.get(`/api/v1/sales/invoices/${invoiceId}`).expect(200)).body;
    const line = inv.lines.find((l: { isBonus: boolean }) => !l.isBonus);
    await post(sm, '/api/v1/sales/returns', { invoiceId, reason: 'RUSAK', lines: [{ invoiceLineId: line.id, qty: '10' }] }).expect(422);
    const r = await post(sm, '/api/v1/sales/returns', { invoiceId, reason: 'RUSAK', lines: [{ invoiceLineId: line.id, qty: '1' }] }).expect(201);
    expect(r.body.status).toBe('PENDING_APPROVAL');
    await post(gh, `/api/v1/sales/returns/${r.body.id}/receive`, { lines: [{ lineId: r.body.lines[0].id, qtyGood: '0', qtyDamaged: '1' }] }).expect(409);
    await decide('SRT', r.body.id, mgr);
    const rec = await post(gh, `/api/v1/sales/returns/${r.body.id}/receive`, { lines: [{ lineId: r.body.lines[0].id, qtyGood: '0', qtyDamaged: '1' }] }).expect(200);
    expect(rec.body.status).toBe('RECEIVED');
    expect((await balance(ids.bat, ids.krt)).onHand).toBe(12);
    const ar = (await fs.agent.get('/api/v1/sales/ar').query({ customerId: ids.customer }).expect(200)).body.data as { kind: string; outstanding: string }[];
    expect(ar).toEqual([expect.objectContaining({ kind: 'CREDIT_NOTE', outstanding: '-51681.60' })]);
  });

  it('tutup SO melepas sisa reservasi; staf keuangan tidak bisa membuat SO', async () => {
    const cur = (await sa.agent.get(`/api/v1/sales/orders/${so.id}`).expect(200)).body;
    await post(sa, `/api/v1/sales/orders/${so.id}/close`, { version: cur.version, reason: 'Sisa tidak jadi dikirim' }).expect(200);
    expect((await balance(ids.bat, ids.a01)).reserved).toBe(0);
    await post(fs, '/api/v1/sales/orders', { customerId: ids.customer, warehouseId: ids.wh, orderDate: today, lines: [{ productId: ids.bat, uomCode: 'DUS', qty: '1' }] }).expect(403);
  });
});

describe('akuntansi & invarian', () => {
  it('checklist: piutang = sub-ledger, persediaan = buku stok; replay idempoten; jurnal seimbang', async () => {
    await flush();
    const ck = (await admin.agent.get('/api/v1/accounting/periods/checklist').query({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }).expect(200)).body;
    const item = (k: string) => ck.items.find((i: { key: string }) => i.key === k);
    expect(item('ar').ok).toBe(true);
    expect(item('inventory').ok).toBe(true);
    const again = await app.get(ReplayService).replay(seeded.companyId);
    expect(again.failed).toEqual([]);
    const unbalanced = await prisma.$queryRaw<{ id: string }[]>`SELECT entry_id AS id FROM accounting.journal_lines GROUP BY entry_id HAVING SUM(debit) <> SUM(credit)`;
    expect(unbalanced).toEqual([]);
    const reserved = await prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM inventory.stock_balances WHERE qty_reserved < 0 OR qty_reserved > GREATEST(qty_on_hand, 0)`;
    expect(Number(reserved[0]!.n)).toBe(0);
  });
});
