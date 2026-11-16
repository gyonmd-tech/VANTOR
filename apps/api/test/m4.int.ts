import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import { OutboxService } from '../src/platform/outbox/outbox.service.js';
import { LedgerService } from '../src/modules/accounting/application/ledger.service.js';
import { ReplayService } from '../src/modules/accounting/application/replay.service.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let seeded: Awaited<ReturnType<typeof createTestApp>>['seeded'];
type Agent = Awaited<ReturnType<typeof loginAs>>;
let admin: Agent;
let gh: Agent; // receives goods, returns
let pur: Agent; // PO & invoices
let ops: Agent; // approves the PO
let fm: Agent; // finance manager: approves PI / PAY / CB / JV, closes periods
let fs: Agent; // finance staff: payments & cash vouchers
let acct: Agent; // accountant: COA, manual journals, reports

const RUN = Date.now().toString(36).toUpperCase().slice(-6);
const PW = 'Rahasia-Uji-12345';
const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const monthStart = `${today.slice(0, 8)}01`;
const post = (a: Agent, url: string, body?: object) => a.agent.post(url).set('x-csrf-token', a.csrf).send(body ?? {});
const ids = { branch: '', wh: '', stg: '', prod: '', supplier: '', cash: '', cashGl: '' };
const flush = async () => {
  while ((await app.get(OutboxService).processBatch()) > 0) {
    /* drain */
  }
};

async function makeUser(username: string, role: string) {
  await post(admin, '/api/v1/users', { username, fullName: `Uji ${username}`, password: PW, roleIds: [seeded.roleIds[role]!], branchIds: [ids.branch] }).expect(201);
  return loginAs(app, username, PW);
}
async function decide(docType: string, docId: string, by: Agent, decision: 'APPROVE' | 'REJECT' = 'APPROVE') {
  const req = await prisma.approvalRequest.findFirstOrThrow({ where: { docType, docId, status: 'PENDING' } });
  await post(by, `/api/v1/approvals/${req.id}/decide`, { decision }).expect(200);
  await flush();
}
const journalOf = (sourceId: string) => prisma.journalEntry.findFirstOrThrow({ where: { sourceId }, include: { lines: true } });
async function keyLine(entry: Awaited<ReturnType<typeof journalOf>>, key: string) {
  const m = await prisma.accountMapping.findFirstOrThrow({ where: { companyId: seeded.companyId, key } });
  return entry.lines.filter((l) => l.accountId === m.accountId).map((l) => [l.debit.toFixed(2), l.credit.toFixed(2)]);
}

beforeAll(async () => {
  ({ app, prisma, seeded } = await createTestApp());
  admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
  ids.branch = (await post(admin, '/api/v1/branches', { code: `AK${RUN}`, name: 'Cabang Uji Akuntansi', kind: 'WAREHOUSE' }).expect(201)).body.id;
  await prisma.userBranchAccess.createMany({ data: [{ userId: seeded.adminId, branchId: ids.branch }], skipDuplicates: true });
  admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
  ids.wh = (await post(admin, '/api/v1/warehouses', { branchId: ids.branch, code: `WA${RUN}`, name: 'Gudang Uji Akuntansi' }).expect(201)).body.id;
  ids.stg = (await post(admin, `/api/v1/warehouses/${ids.wh}/locations`, { code: 'STG', name: 'STG', type: 'STAGING' }).expect(201)).body.id;
  const categoryId = (await prisma.category.findFirstOrThrow({ where: { code: 'UMUM' } })).id;
  ids.prod = (await post(admin, '/api/v1/products', { code: `AP-${RUN}`, name: 'Minyak Uji', categoryId, baseUom: 'PCS' }).expect(201)).body.id;
  ids.supplier = (await post(admin, '/api/v1/partners', { code: `sak-${RUN}`, name: 'Pabrik Uji Akuntansi', isCustomer: false, isSupplier: true, supplier: { paymentTermDays: 30, leadTimeDays: 2 } }).expect(201)).body.id;
  gh = await makeUser(`agh.${RUN}`.toLowerCase(), 'WAREHOUSE_HEAD');
  pur = await makeUser(`apur.${RUN}`.toLowerCase(), 'PURCHASING_STAFF');
  ops = await makeUser(`aops.${RUN}`.toLowerCase(), 'OPS_MANAGER');
  fm = await makeUser(`afm.${RUN}`.toLowerCase(), 'FINANCE_MANAGER');
  fs = await makeUser(`afs.${RUN}`.toLowerCase(), 'FINANCE_STAFF');
  acct = await makeUser(`aac.${RUN}`.toLowerCase(), 'ACCOUNTANT');
  await flush();
}, 120_000);

afterAll(async () => {
  await app?.close();
});

let gr: { id: string; lines: { id: string }[] };
let invA: { id: string; total: string; status: string };
let invB: { id: string; total: string };

describe('jurnal otomatis dari pembelian (ADR-017)', () => {
  it('GR → Persediaan / GRNI di cabang gudang', async () => {
    const po = await post(pur, '/api/v1/purchasing/orders', { supplierId: ids.supplier, warehouseId: ids.wh, orderDate: today, lines: [{ productId: ids.prod, uomCode: 'PCS', qty: '10', price: '10000' }] }).expect(201);
    await post(pur, `/api/v1/purchasing/orders/${po.body.id}/submit`, { version: po.body.version }).expect(200);
    await decide('PO', po.body.id, ops);
    const order = (await pur.agent.get(`/api/v1/purchasing/orders/${po.body.id}`).expect(200)).body;
    gr = (await post(gh, '/api/v1/purchasing/receipts', { orderId: order.id, lines: [{ orderLineId: order.lines[0].id, qtyAccepted: '10' }] }).expect(201)).body;
    await flush();
    const j = await journalOf(gr.id);
    expect(j.sourceType).toBe('GOODS_RECEIPT');
    expect(await keyLine(j, 'INVENTORY')).toEqual([['100000.00', '0.00']]);
    expect(await keyLine(j, 'GRNI')).toEqual([['0.00', '100000.00']]);
    expect(j.lines.every((l) => l.branchId === ids.branch)).toBe(true);
    // Stock event of the same GR gives no second journal.
    expect(await prisma.journalEntry.count({ where: { sourceId: gr.id } })).toBe(1);
  });

  it('tagihan 3% lebih mahal (disetujui) → GRNI + PPN masukan + selisih harga / utang; tagihan cocok langsung', async () => {
    const a = await post(pur, '/api/v1/purchasing/invoices', { supplierId: ids.supplier, supplierInvoiceNo: `IA-${RUN}`, invoiceDate: today, lines: [{ receiptLineId: gr.lines[0]!.id, qty: '6', netPrice: '10300' }] }).expect(201);
    expect(a.body.status).toBe('PENDING_APPROVAL');
    await decide('PI', a.body.id, fm);
    invA = (await pur.agent.get(`/api/v1/purchasing/invoices/${a.body.id}`).expect(200)).body;
    const j = await journalOf(invA.id);
    expect(await keyLine(j, 'GRNI')).toEqual([['60000.00', '0.00']]);
    expect(await keyLine(j, 'PRICE_VARIANCE')).toEqual([['1800.00', '0.00']]);
    const vat = await keyLine(j, 'VAT_IN');
    expect(Number(vat[0]![0]) + 60000 + 1800).toBe(Number(invA.total));
    expect(await keyLine(j, 'AP')).toEqual([['0.00', invA.total]]);

    const b = await post(pur, '/api/v1/purchasing/invoices', { supplierId: ids.supplier, supplierInvoiceNo: `IB-${RUN}`, invoiceDate: today, lines: [{ receiptLineId: gr.lines[0]!.id, qty: '4', netPrice: '10000' }] }).expect(201);
    expect(b.body.status).toBe('READY');
    invB = b.body;
    await flush();
    const ap = await fs.agent.get('/api/v1/accounting/ap').query({ supplierId: ids.supplier }).expect(200);
    expect(ap.body.data.map((x: { docNo: string; outstanding: string }) => x.outstanding).sort()).toEqual([invA.total, invB.total].sort());
  });

  it('retur setelah ditagih → nota debit (AP) & PPN masukan berkurang', async () => {
    const ret = await post(gh, '/api/v1/purchasing/returns', { reason: 'RUSAK', lines: [{ receiptLineId: gr.lines[0]!.id, locationId: ids.stg, qty: '1' }] }).expect(201);
    expect(ret.body.status).toBe('POSTED');
    await flush();
    const j = await journalOf(ret.body.id);
    expect(await keyLine(j, 'INVENTORY')).toEqual([['0.00', '10000.00']]);
    expect(await keyLine(j, 'AP')).toEqual([['11100.00', '0.00']]);
    expect(await keyLine(j, 'VAT_IN')).toEqual([['0.00', '1100.00']]);
    const dn = await prisma.apItem.findFirstOrThrow({ where: { sourceId: ret.body.id } });
    expect([dn.kind, dn.amount.toFixed(2)]).toEqual(['DEBIT_NOTE', '-11100.00']);
  });
});

describe('pembayaran supplier (Q2)', () => {
  it('bayar 2 tagihan (satu sebagian) + biaya transfer, disetujui Manajer Keuangan', async () => {
    const c = await post(acct, '/api/v1/accounting/cash-accounts', { code: `BK${RUN}`, name: 'Bank Uji', kind: 'BANK', branchId: ids.branch, bankName: 'BCA' }).expect(201);
    ids.cash = c.body.id;
    ids.cashGl = c.body.account.id;
    expect(c.body.account.code).toMatch(/^1-1200\.\d{2}$/);
    const items = (await fs.agent.get('/api/v1/accounting/ap').query({ supplierId: ids.supplier }).expect(200)).body.data as { id: string; sourceId: string; outstanding: string }[];
    const a = items.find((i) => i.sourceId === invA.id)!;
    const b = items.find((i) => i.sourceId === invB.id)!;
    const over = await post(fs, '/api/v1/accounting/payments', { supplierId: ids.supplier, cashAccountId: ids.cash, paymentDate: today, allocations: [{ apItemId: a.id, amount: String(Number(a.outstanding) + 1) }] }).expect(422);
    expect(over.body.code).toBe('ACC_OVER_ALLOCATION');
    await post(pur, '/api/v1/accounting/payments', { supplierId: ids.supplier, cashAccountId: ids.cash, paymentDate: today, allocations: [{ apItemId: a.id, amount: '1' }] }).expect(403);

    const pay = await post(fs, '/api/v1/accounting/payments', {
      supplierId: ids.supplier,
      cashAccountId: ids.cash,
      paymentDate: today,
      reference: `TRX-${RUN}`,
      bankFee: '6500',
      allocations: [
        { apItemId: a.id, amount: a.outstanding },
        { apItemId: b.id, amount: '20000' },
      ],
    }).expect(201);
    expect(pay.body.status).toBe('PENDING_APPROVAL');
    // A second payment cannot take what the first one holds.
    await post(fs, '/api/v1/accounting/payments', { supplierId: ids.supplier, cashAccountId: ids.cash, paymentDate: today, allocations: [{ apItemId: a.id, amount: '1' }] }).expect(422);
    await decide('PAY', pay.body.id, fm);

    const p = (await fs.agent.get(`/api/v1/accounting/payments/${pay.body.id}`).expect(200)).body;
    expect(p.status).toBe('POSTED');
    const j = await journalOf(pay.body.id);
    const allocated = (Number(a.outstanding) + 20000).toFixed(2);
    expect(await keyLine(j, 'AP')).toEqual([[allocated, '0.00']]);
    expect(await keyLine(j, 'BANK_FEE')).toEqual([['6500.00', '0.00']]);
    expect(j.lines.find((l) => l.accountId === ids.cashGl)!.credit.toFixed(2)).toBe((Number(allocated) + 6500).toFixed(2));
    expect((await pur.agent.get(`/api/v1/purchasing/invoices/${invA.id}`).expect(200)).body.status).toBe('PAID');
    expect((await pur.agent.get(`/api/v1/purchasing/invoices/${invB.id}`).expect(200)).body.status).toBe('READY');
    const left = (await fs.agent.get('/api/v1/accounting/ap').query({ supplierId: ids.supplier }).expect(200)).body.data as { sourceId: string; outstanding: string }[];
    expect(left.find((i) => i.sourceId === invB.id)!.outstanding).toBe((Number(invB.total) - 20000).toFixed(2));
  });
});

describe('kas/bank (Q5)', () => {
  it('kas masuk modal ≥ 5 jt butuh approval; kas keluar < 5 jt langsung; buku kas bersaldo berjalan', async () => {
    const accounts = (await fs.agent.get('/api/v1/accounting/accounts/postable').expect(200)).body as { id: string; code: string }[];
    const acc = (code: string) => accounts.find((x) => x.code === code)!.id;
    const inn = await post(fs, '/api/v1/accounting/cash-vouchers', { kind: 'IN', cashAccountId: ids.cash, voucherDate: today, description: 'Setoran modal', lines: [{ accountId: acc('3-1000'), branchId: ids.branch, amount: '10000000' }] }).expect(201);
    expect(inn.body.status).toBe('PENDING_APPROVAL');
    await decide('CB', inn.body.id, fm);
    const out = await post(fs, '/api/v1/accounting/cash-vouchers', {
      kind: 'OUT',
      cashAccountId: ids.cash,
      voucherDate: today,
      partyName: 'PLN',
      description: 'Listrik gudang',
      lines: [
        { accountId: acc('6-1300'), branchId: ids.branch, amount: '1500000' },
        { accountId: acc('6-1600'), branchId: ids.branch, amount: '500000', memo: 'ATK' },
      ],
    }).expect(201);
    expect(out.body.status).toBe('POSTED');
    await post(fs, '/api/v1/accounting/cash-vouchers', { kind: 'OUT', cashAccountId: ids.cash, voucherDate: today, description: 'Akun induk', lines: [{ accountId: (await prisma.account.findFirstOrThrow({ where: { code: '6-0000' } })).id, branchId: ids.branch, amount: '1' }] }).expect(422);
    await post(fs, '/api/v1/accounting/cash-vouchers', { kind: 'TRANSFER', cashAccountId: ids.cash, toCashAccountId: ids.cash, voucherDate: today, description: 'x', amount: '1' }).expect(400);

    const book = (await fs.agent.get('/api/v1/accounting/cash-book').query({ cashAccountId: ids.cash, from: monthStart, to: today }).expect(200)).body;
    expect(book.rows.map((r: { in: string; out: string }) => [r.in, r.out])).toContainEqual(['10000000.00', '0.00']);
    expect(book.rows.map((r: { out: string }) => r.out)).toContainEqual('2000000.00');
    expect(book.closing).toBe(book.rows[book.rows.length - 1].balance);
  });
});

describe('jurnal manual (ACC-R07)', () => {
  it('harus seimbang; disetujui Manajer Keuangan; bisa dibalik', async () => {
    const accounts = (await acct.agent.get('/api/v1/accounting/accounts').expect(200)).body as { id: string; code: string }[];
    const acc = (code: string) => accounts.find((x) => x.code === code)!.id;
    const bad = await post(acct, '/api/v1/accounting/manual-journals', { entryDate: today, description: 'Tidak seimbang', lines: [{ accountId: acc('6-1800'), debit: '100' }, { accountId: acc('1-2900'), credit: '90' }] }).expect(422);
    expect(bad.body.code).toBe('ACC_UNBALANCED');
    const jv = await post(acct, '/api/v1/accounting/manual-journals', { entryDate: today, description: 'Penyusutan bulan ini', lines: [{ accountId: acc('6-1800'), branchId: ids.branch, debit: '250000' }, { accountId: acc('1-2900'), branchId: ids.branch, credit: '250000' }] }).expect(201);
    expect(jv.body.status).toBe('PENDING_APPROVAL');
    await decide('JV', jv.body.id, fm);
    const posted = (await acct.agent.get(`/api/v1/accounting/manual-journals/${jv.body.id}`).expect(200)).body;
    expect(posted.status).toBe('POSTED');
    // Automatic journals cannot be reversed by hand.
    const auto = await journalOf(gr.id);
    expect((await post(acct, `/api/v1/accounting/journals/${auto.id}/reverse`, { entryDate: today }).expect(422)).body.code).toBe('ACC_AUTO_JOURNAL_LOCKED');
    const rev = await post(acct, `/api/v1/accounting/journals/${posted.journalId}/reverse`, { entryDate: today }).expect(201);
    await decide('JV', rev.body.id, fm);
    const orig = (await acct.agent.get(`/api/v1/accounting/journals/${posted.journalId}`).expect(200)).body;
    expect(orig.status).toBe('REVERSED');
  });
});

describe('periode (ADR-018)', () => {
  it('tutup Januari 2020 → dokumen bertanggal itu ditolak; event terlambat dialihkan; buka ulang wajib alasan', async () => {
    // The test database survives runs: start from an open January 2020.
    if ((await prisma.fiscalPeriod.findFirst({ where: { companyId: seeded.companyId, year: 2020, month: 1 } }))?.status === 'CLOSED') {
      await post(fm, '/api/v1/accounting/periods/reopen', { year: 2020, month: 1, reason: 'Mulai uji dari periode terbuka' }).expect(200);
    }
    const ck = (await fm.agent.get('/api/v1/accounting/periods/checklist').query({ year: 2020, month: 1 }).expect(200)).body;
    expect(ck.items.filter((i: { ok: boolean; blocking: boolean }) => i.blocking && !i.ok)).toEqual([]);
    expect(ck.canClose).toBe(true);
    await post(acct, '/api/v1/accounting/periods/close', { year: 2020, month: 1 }).expect(403);
    const closed = await post(fm, '/api/v1/accounting/periods/close', { year: 2020, month: 1 }).expect(200);
    expect(closed.body.status).toBe('CLOSED');
    await post(fm, '/api/v1/accounting/periods/close', { year: 2020, month: 1 }).expect(409);

    const inv = await post(pur, '/api/v1/purchasing/invoices', { supplierId: ids.supplier, supplierInvoiceNo: `IC-${RUN}`, invoiceDate: '2020-01-15', lines: [{ receiptLineId: gr.lines[0]!.id, qty: '1', netPrice: '10000' }] }).expect(422);
    expect(inv.body.code).toBe('ACC_PERIOD_CLOSED');
    const cv = await post(fs, '/api/v1/accounting/cash-vouchers', { kind: 'TRANSFER', cashAccountId: ids.cash, toCashAccountId: (await prisma.cashAccount.findFirstOrThrow({ where: { code: 'KAS-HO' } })).id, voucherDate: '2020-01-15', description: 'Transfer lama', amount: '1' }).expect(422);
    expect(cv.body.code).toBe('ACC_PERIOD_CLOSED');

    // A late event for January lands on 1 February with a note.
    const late = await prisma.tx((tx) =>
      app.get(LedgerService).post(tx, seeded.companyId, {
        date: '2020-01-20',
        sourceType: 'MANUAL',
        sourceId: null,
        sourceNo: `LATE-${RUN}`,
        description: 'Event terlambat (uji)',
        lines: [
          { key: 'BANK_FEE', branchId: ids.branch, debit: '1.00', credit: '0.00' },
          { key: 'PURCHASE_DISCOUNT', branchId: ids.branch, debit: '0.00', credit: '1.00' },
        ],
      }),
    );
    expect(late).toMatchObject({ entryDate: '2020-02-01', redirectedFrom: '2020-01' });
    const redirected = (await acct.agent.get('/api/v1/accounting/journals').query({ redirected: 'true', q: `LATE-${RUN}` }).expect(200)).body;
    expect(redirected.data).toHaveLength(1);

    await post(fm, '/api/v1/accounting/periods/reopen', { year: 2020, month: 1, reason: '' }).expect(400);
    const re = await post(fm, '/api/v1/accounting/periods/reopen', { year: 2020, month: 1, reason: 'Koreksi uji integrasi' }).expect(200);
    expect(re.body.status).toBe('OPEN');
  });
});

describe('laporan, replay & invarian', () => {
  it('neraca saldo & neraca seimbang; L/R per cabang memuat beban cabang uji', async () => {
    const tb = (await acct.agent.get('/api/v1/accounting/reports/trial-balance').query({ from: monthStart, to: today }).expect(200)).body;
    expect(tb.balanced).toBe(true);
    const bs = (await acct.agent.get('/api/v1/accounting/reports/balance-sheet').query({ from: monthStart, to: today }).expect(200)).body;
    expect(bs.balanced).toBe(true);
    const pl = (await acct.agent.get('/api/v1/accounting/reports/profit-loss').query({ from: monthStart, to: today, byBranch: 'true', branchId: ids.branch }).expect(200)).body;
    expect(pl.columns.map((c: { label: string }) => c.label)).toEqual([`AK${RUN}`, 'Total']);
    const opex = pl.sections.find((s: { group: string }) => s.group === 'OPEX');
    // listrik 1.5 jt + ATK 0.5 jt (depreciation reversed → 0)
    expect(opex.totals[0]).toBe('2000000.00');
    const cf = (await acct.agent.get('/api/v1/accounting/reports/cash-flow').query({ from: monthStart, to: today, branchId: ids.branch }).expect(200)).body;
    expect(cf.sections.find((s: { key: string }) => s.key === 'FINANCING').total).toBe('10000000.00');
    await fs.agent.get('/api/v1/accounting/reports/trial-balance').query({ from: monthStart, to: today }).expect(403);
  });

  it('replay kedua tidak menambah jurnal; setiap jurnal seimbang', async () => {
    const replay = app.get(ReplayService);
    await replay.replay(seeded.companyId);
    const again = await replay.replay(seeded.companyId);
    expect(again.posted).toBe(0);
    expect(again.failed).toEqual([]);
    const unbalanced = await prisma.$queryRaw<{ id: string }[]>`
      SELECT entry_id AS id FROM accounting.journal_lines GROUP BY entry_id HAVING SUM(debit) <> SUM(credit)`;
    expect(unbalanced).toEqual([]);
    const dup = await prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM accounting.journal_entries WHERE source_event_id IS NOT NULL GROUP BY source_event_id HAVING COUNT(*) > 1`;
    expect(dup).toEqual([]);
  }, 180_000); // replays every outbox event of the (growing, shared) test database twice
});
