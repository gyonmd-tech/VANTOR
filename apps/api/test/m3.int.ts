import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { uuidv7 } from '@vantor/domain-kit';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import { OutboxService } from '../src/platform/outbox/outbox.service.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let seeded: Awaited<ReturnType<typeof createTestApp>>['seeded'];
type Agent = Awaited<ReturnType<typeof loginAs>>;
let admin: Agent;
let gh: Agent; // kepala gudang: PR, GR, retur
let pur: Agent; // purchasing: PO, tagihan
let ops: Agent; // approves PO level 1
let dir: Agent; // approves PO level 2 (≥ Rp 50 jt)
let fin: Agent; // approves mismatching invoices

const RUN = Date.now().toString(36).toUpperCase().slice(-6);
const PW = 'Rahasia-Uji-12345';
const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const plusDays = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const post = (a: Agent, url: string, body?: object) => a.agent.post(url).set('x-csrf-token', a.csrf).send(body ?? {});
const put = (a: Agent, url: string, body: object) => a.agent.put(url).set('x-csrf-token', a.csrf).send(body);
const ids = { branch: '', wh: '', bat: '', nob: '', supplier: '', loc: {} as Record<string, string> };

async function makeUser(username: string, role: string) {
  await post(admin, '/api/v1/users', { username, fullName: `Uji ${username}`, password: PW, roleIds: [seeded.roleIds[role]!], branchIds: [ids.branch] }).expect(201);
  return loginAs(app, username, PW);
}
async function decide(adjOrDoc: { docType: string; docId: string }, by: Agent, decision: 'APPROVE' | 'REJECT' = 'APPROVE') {
  const req = await prisma.approvalRequest.findFirstOrThrow({ where: { docType: adjOrDoc.docType, docId: adjOrDoc.docId, status: 'PENDING' } });
  await post(by, `/api/v1/approvals/${req.id}/decide`, { decision }).expect(200);
  await app.get(OutboxService).processBatch();
}
async function stock(productId: string, locCode: string) {
  const rows = await prisma.stockBalance.findMany({ where: { productId, locationId: ids.loc[locCode]! } });
  return rows.reduce((s, r) => s + Number(r.qtyOnHand), 0);
}

beforeAll(async () => {
  ({ app, prisma, seeded } = await createTestApp());
  admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
  const b = await post(admin, '/api/v1/branches', { code: `PD${RUN}`, name: 'DC Uji Pembelian', kind: 'WAREHOUSE' }).expect(201);
  ids.branch = b.body.id;
  await prisma.userBranchAccess.createMany({ data: [{ userId: seeded.adminId, branchId: ids.branch }], skipDuplicates: true });
  admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
  const w = await post(admin, '/api/v1/warehouses', { branchId: ids.branch, code: `WP${RUN}`, name: 'Gudang Uji Pembelian' }).expect(201);
  ids.wh = w.body.id;
  for (const [code, type] of [
    ['STG', 'STAGING'],
    ['A-01', 'STORAGE'],
    ['KRT', 'QUARANTINE'],
  ] as const) {
    const r = await post(admin, `/api/v1/warehouses/${ids.wh}/locations`, { code, name: code, type }).expect(201);
    ids.loc[code] = r.body.id;
  }
  const categoryId = (await prisma.category.findFirstOrThrow({ where: { code: 'UMUM' } })).id;
  ids.bat = (await post(admin, '/api/v1/products', { code: `PB-${RUN}`, name: 'Susu Kotak Uji', categoryId, baseUom: 'PCS', trackBatch: true }).expect(201)).body.id;
  ids.nob = (await post(admin, '/api/v1/products', { code: `PN-${RUN}`, name: 'Sabun Uji', categoryId, baseUom: 'PCS' }).expect(201)).body.id;
  await prisma.productUom.create({ data: { id: uuidv7(), productId: ids.bat, uomCode: 'DUS', factorToBase: 12 } });
  const s = await post(admin, '/api/v1/partners', {
    code: `sup-${RUN}`,
    name: 'Pabrik Uji',
    isCustomer: false,
    isSupplier: true,
    supplier: { paymentTermDays: 30, leadTimeDays: 3, overReceiptPct: '2' },
  }).expect(201);
  ids.supplier = s.body.id;
  expect(s.body.supplier.overReceiptPct).toBe('2');

  gh = await makeUser(`pgh.${RUN}`.toLowerCase(), 'WAREHOUSE_HEAD');
  pur = await makeUser(`pur.${RUN}`.toLowerCase(), 'PURCHASING_STAFF');
  ops = await makeUser(`pops.${RUN}`.toLowerCase(), 'OPS_MANAGER');
  dir = await makeUser(`pdir.${RUN}`.toLowerCase(), 'DIRECTOR');
  fin = await makeUser(`pfin.${RUN}`.toLowerCase(), 'FINANCE_MANAGER');
}, 120_000);

afterAll(async () => {
  await app?.close();
});

let order: { id: string; version: number; lines: { id: string; product: { id: string } }[] };
let gr1: { lines: { id: string; product: { id: string } }[] };
let gr2: { lines: { id: string; product: { id: string } }[] };

describe('PR → PO (C2–C4)', () => {
  it('kepala gudang membuat & mengajukan PR; purchasing menggabungkannya jadi PO', async () => {
    const pr = await post(gh, '/api/v1/purchasing/requests', {
      warehouseId: ids.wh,
      lines: [
        { productId: ids.bat, uomCode: 'DUS', qty: '10' },
        { productId: ids.nob, uomCode: 'PCS', qty: '24' },
      ],
    }).expect(201);
    expect(pr.body.docNo).toMatch(new RegExp(`^PR/PD${RUN}/`));
    await post(gh, `/api/v1/purchasing/requests/${pr.body.id}/submit`, { version: pr.body.version }).expect(200);

    const open = await pur.agent.get('/api/v1/purchasing/requests/open-lines').query({ warehouseId: ids.wh }).expect(200);
    const mine = (open.body as { id: string; requestId: string }[]).filter((l) => l.requestId === pr.body.id);
    expect(mine).toHaveLength(2);
    const po = await post(pur, '/api/v1/purchasing/orders/from-requests', { supplierId: ids.supplier, warehouseId: ids.wh, prLineIds: mine.map((l) => l.id) }).expect(201);
    expect(po.body.status).toBe('DRAFT');
    expect(po.body.lines.map((l: { qty: string; prDocNo: string }) => [l.qty, l.prDocNo])).toEqual([
      ['10.0000', pr.body.docNo],
      ['24.0000', pr.body.docNo],
    ]);
    const after = await gh.agent.get(`/api/v1/purchasing/requests/${pr.body.id}`).expect(200);
    expect(after.body.status).toBe('DONE');

    // Prices: 120.000/DUS with 10% + 2% and 1 bonus DUS; 5.000/PCS.
    const upd = await put(pur, `/api/v1/purchasing/orders/${po.body.id}?version=${po.body.version}`, {
      supplierId: ids.supplier,
      warehouseId: ids.wh,
      orderDate: today,
      expectedDate: plusDays(3),
      lines: [
        { productId: ids.bat, uomCode: 'DUS', qty: '10', bonusQty: '1', price: '120000', disc1: '10', disc2: '2', prLineId: po.body.lines[0].prLineId },
        { productId: ids.nob, uomCode: 'PCS', qty: '24', price: '5000', prLineId: po.body.lines[1].prLineId },
      ],
    }).expect(200);
    expect(upd.body.lines[0].netPrice).toBe('105840.0000');
    expect(upd.body.lines[0].amount).toBe('1058400.00');
    // 1.058.400 + 120.000 = 1.178.400 + PPN 11% 129.624
    expect([upd.body.subtotal, upd.body.vatAmount, upd.body.total]).toEqual(['1178400.00', '129624.00', '1308024.00']);
    order = upd.body;
  });

  it('approval PO: < Rp 50 jt cukup Manajer Operasional', async () => {
    const sub = await post(pur, `/api/v1/purchasing/orders/${order.id}/submit`, { version: order.version }).expect(200);
    expect(sub.body.status).toBe('PENDING_APPROVAL');
    await decide({ docType: 'PO', docId: order.id }, ops);
    const o = await pur.agent.get(`/api/v1/purchasing/orders/${order.id}`).expect(200);
    expect(o.body.status).toBe('APPROVED');
    order = o.body;
    const last = await pur.agent.get('/api/v1/purchasing/last-prices').query({ supplierId: ids.supplier, productIds: ids.bat }).expect(200);
    expect(last.body[0]).toMatchObject({ uomCode: 'DUS', price: '120000.0000', disc1: '10', disc2: '2' });
  });

  it('PO ≥ Rp 50 jt butuh Direktur juga; PO bisa ditutup dengan alasan', async () => {
    const big = await post(pur, '/api/v1/purchasing/orders', {
      supplierId: ids.supplier,
      warehouseId: ids.wh,
      orderDate: today,
      lines: [{ productId: ids.nob, uomCode: 'PCS', qty: '12000', price: '5000' }],
    }).expect(201);
    await post(pur, `/api/v1/purchasing/orders/${big.body.id}/submit`, { version: big.body.version }).expect(200);
    await decide({ docType: 'PO', docId: big.body.id }, ops);
    expect((await pur.agent.get(`/api/v1/purchasing/orders/${big.body.id}`)).body.status).toBe('PENDING_APPROVAL');
    await decide({ docType: 'PO', docId: big.body.id }, dir);
    const ok = await pur.agent.get(`/api/v1/purchasing/orders/${big.body.id}`).expect(200);
    expect(ok.body.status).toBe('APPROVED');
    await post(pur, `/api/v1/purchasing/orders/${big.body.id}/close`, { version: ok.body.version, reason: 'x' }).expect(400);
    const closed = await post(pur, `/api/v1/purchasing/orders/${big.body.id}/close`, { version: ok.body.version, reason: 'Pabrik kehabisan stok' }).expect(200);
    expect(closed.body.status).toBe('CLOSED');
  });
});

describe('penerimaan barang (C6, ADR-016)', () => {
  it('GR sebagian: bonus berharga 0, rusak ke karantina, ditolak tidak masuk stok', async () => {
    const [bat, nob] = order.lines;
    // Supplier tolerance 2%: 24 × 1,02 = 24,48 → 25 refused.
    const over = await post(gh, '/api/v1/purchasing/receipts', {
      orderId: order.id,
      lines: [{ orderLineId: nob!.id, qtyAccepted: '25' }],
    }).expect(422);
    expect(over.body.code).toBe('PUR_OVER_RECEIPT');
    // Batch-tracked product without a batch is refused by the stock engine.
    await post(gh, '/api/v1/purchasing/receipts', { orderId: order.id, lines: [{ orderLineId: bat!.id, qtyAccepted: '1' }] }).expect(422);

    const res = await post(gh, '/api/v1/purchasing/receipts', {
      orderId: order.id,
      deliveryNo: `SJ-${RUN}`,
      lines: [
        { orderLineId: bat!.id, qtyAccepted: '7', qtyQuarantine: '2', qtyRejected: '1', bonusQty: '1', batchNo: `b${RUN}`, expiryDate: plusDays(300) },
        { orderLineId: nob!.id, qtyAccepted: '24' },
      ],
    }).expect(201);
    gr1 = res.body;
    expect(res.body.docNo).toMatch(/^GR\//);
    expect(await stock(ids.bat, 'STG')).toBe((7 + 1) * 12); // accepted + bonus
    expect(await stock(ids.bat, 'KRT')).toBe(2 * 12);
    // Cost 105.840 / 12 = 8.820 per PCS; 108 paid + 12 bonus at 0 → 108 × 8.820 / 120 = 7.938
    const cost = await prisma.productCost.findUniqueOrThrow({ where: { productId: ids.bat } });
    expect(cost.avgCost.toFixed(4)).toBe('7938.0000');
    expect((await gh.agent.get(`/api/v1/purchasing/orders/${order.id}`)).body.status).toBe('PARTIAL');
  });

  it('GR kedua melengkapi PO', async () => {
    const bat = order.lines[0]!;
    const res = await post(gh, '/api/v1/purchasing/receipts', {
      orderId: order.id,
      lines: [{ orderLineId: bat.id, qtyAccepted: '1', batchNo: `b${RUN}` }],
    }).expect(201);
    gr2 = res.body;
    const o = await gh.agent.get(`/api/v1/purchasing/orders/${order.id}`).expect(200);
    expect(o.body.status).toBe('RECEIVED');
    await post(gh, '/api/v1/purchasing/receipts', { orderId: order.id, lines: [{ orderLineId: bat.id, qtyAccepted: '1', batchNo: `b${RUN}` }] }).expect(422);
  });
});

describe('retur pembelian (C8)', () => {
  it('retur 2 dus dari karantina; tidak bisa melebihi yang diterima', async () => {
    const batLine = gr1.lines.find((l) => l.product.id === ids.bat)!;
    await post(gh, '/api/v1/purchasing/returns', { reason: 'RUSAK', lines: [{ receiptLineId: batLine.id, locationId: ids.loc.KRT, qty: '11' }] }).expect(422);
    const ret = await post(gh, '/api/v1/purchasing/returns', { reason: 'RUSAK', notes: 'Dus penyok', lines: [{ receiptLineId: batLine.id, locationId: ids.loc.KRT, qty: '2' }] }).expect(201);
    expect(ret.body.status).toBe('POSTED'); // no PRT rule → auto-approved
    expect(ret.body.value).toBe('211680.00');
    expect(await stock(ids.bat, 'KRT')).toBe(0);
  });
});

describe('tagihan supplier & 3-way match (C9)', () => {
  it('cocok → siap bayar, jatuh tempo dari termin; harga beda 3% → approval keuangan', async () => {
    const batGr1 = gr1.lines.find((l) => l.product.id === ids.bat)!;
    const nobGr1 = gr1.lines.find((l) => l.product.id === ids.nob)!;
    const open = await pur.agent.get('/api/v1/purchasing/receipts/open-lines').query({ supplierId: ids.supplier, purpose: 'invoice' }).expect(200);
    const inv1Line = (open.body as { id: string; invoiceable: string }[]).find((l) => l.id === batGr1.id)!;
    expect(inv1Line.invoiceable).toBe('7.0000'); // 7 + 2 quarantine − 2 returned

    const a = await post(pur, '/api/v1/purchasing/invoices', {
      supplierId: ids.supplier,
      supplierInvoiceNo: `INV-${RUN}-1`,
      taxInvoiceNo: '010.000-26.00000001',
      invoiceDate: today,
      lines: [
        { receiptLineId: batGr1.id, qty: '7', netPrice: '105840' },
        { receiptLineId: nobGr1.id, qty: '24', netPrice: '5000' },
      ],
    }).expect(201);
    expect(a.body.status).toBe('READY');
    expect(a.body.dueDate).toBe(plusDays(30));
    expect([a.body.subtotal, a.body.vatAmount, a.body.total]).toEqual(['860880.00', '94696.80', '955576.80']);

    const dup = await post(pur, '/api/v1/purchasing/invoices', { supplierId: ids.supplier, supplierInvoiceNo: `INV-${RUN}-1`, invoiceDate: today, lines: [{ receiptLineId: gr2.lines[0]!.id, qty: '1', netPrice: '105840' }] }).expect(409);
    expect(dup.body.code).toBe('PUR_DUPLICATE_INVOICE_NO');

    const b = await post(pur, '/api/v1/purchasing/invoices', {
      supplierId: ids.supplier,
      supplierInvoiceNo: `INV-${RUN}-2`,
      invoiceDate: today,
      lines: [{ receiptLineId: gr2.lines[0]!.id, qty: '1', netPrice: '109015.20' }],
    }).expect(201);
    expect(b.body.status).toBe('PENDING_APPROVAL');
    expect(b.body.lines[0].mismatch).toBe('Harga +3.00% dari PO');
    await decide({ docType: 'PI', docId: b.body.id }, fin);
    expect((await pur.agent.get(`/api/v1/purchasing/invoices/${b.body.id}`)).body.status).toBe('READY');

    // Everything of GR1 is billed now.
    const left = await pur.agent.get('/api/v1/purchasing/receipts/open-lines').query({ supplierId: ids.supplier, purpose: 'invoice' }).expect(200);
    expect((left.body as { receiptId: string }[]).filter((l) => l.receiptId === (gr1 as unknown as { id: string }).id)).toHaveLength(0);
  });
});

describe('laporan, izin, event', () => {
  it('ringkasan, izin per peran, dan event bernilai', async () => {
    const s = await pur.agent.get('/api/v1/purchasing/summary').expect(200);
    expect(s.body).toMatchObject({ pendingApproval: 0 });
    await post(gh, '/api/v1/purchasing/orders', { supplierId: ids.supplier, warehouseId: ids.wh, orderDate: today, lines: [{ productId: ids.nob, uomCode: 'PCS', qty: '1', price: '1' }] }).expect(403);
    await post(pur, '/api/v1/purchasing/receipts', { orderId: order.id, lines: [{ orderLineId: order.lines[1]!.id, qtyAccepted: '1' }] }).expect(403);
    const events = await prisma.outboxEvent.findMany({ where: { type: { in: ['purchasing.GoodsReceived', 'purchasing.PurchaseReturned', 'purchasing.SupplierInvoiceReady'] }, aggregateId: { in: [(gr1 as unknown as { id: string }).id] } } });
    expect(events).toHaveLength(1);
  });

  it('invarian stok tetap benar (I2)', async () => {
    const mismatch = await prisma.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(*) AS n FROM inventory.stock_balances b
      LEFT JOIN (SELECT product_id, location_id, batch_id, SUM(qty_base) AS q FROM inventory.stock_movements GROUP BY 1, 2, 3) m
        ON m.product_id = b.product_id AND m.location_id = b.location_id AND m.batch_id = b.batch_id
      WHERE b.qty_on_hand <> COALESCE(m.q, 0)`;
    expect(Number(mismatch[0]!.n)).toBe(0);
  });
});
