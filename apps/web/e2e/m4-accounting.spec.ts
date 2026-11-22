import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

// Next.js 16 keeps visited routes mounted but hidden: query with getByRole/getByLabel (accessibility tree).
const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };
const demoPassword = process.env.SEED_DEMO_PASSWORD ?? '';

async function login(page: Page, username: string, password: string) {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page).toHaveURL(/\/(dashboard|start|inventory|products|purchasing|sales|distribution|store|accounting|analytics|office|admin|hrd|absensi|pos)(\/|\?|$)/);
}

async function call<T>(page: Page, method: 'GET' | 'POST', url: string, data?: object): Promise<T> {
  const csrf = (await page.context().cookies()).find((c) => c.name === 'csrf')?.value ?? '';
  const res = await page.request.fetch(`/api/v1${url}`, { method, headers: { 'x-csrf-token': csrf }, data });
  expect(res.ok(), `${method} ${url}: ${res.status()} ${await res.text()}`).toBeTruthy();
  return (await res.json()) as T;
}

async function as(browser: Browser, username: string, mobile = false): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'id-ID' } : { viewport: { width: 1280, height: 800 }, locale: 'id-ID' });
  const page = await ctx.newPage();
  await login(page, username, username === admin.username ? admin.password : demoPassword);
  return { ctx, page };
}

async function approveVia(page: Page, docType: string, docNo: string) {
  type Req = { id: string; docType: string; docNo: string; canDecide: boolean };
  await expect(async () => {
    const list = await call<{ data: Req[] }>(page, 'GET', '/approvals?box=mine&pageSize=100');
    const r = list.data.find((x) => x.docType === docType && x.docNo === docNo && x.canDecide);
    expect(r).toBeTruthy();
    await call(page, 'POST', `/approvals/${r!.id}/decide`, { decision: 'APPROVE' });
  }).toPass({ timeout: 30_000 });
}

test('Keuangan: tagihan → bayar (approval di HP) → kas keluar → laporan per cabang → tutup buku', async ({ page, browser }, info) => {
  test.skip(!admin.password || !demoPassword, 'SEED_ADMIN_PASSWORD / SEED_DEMO_PASSWORD not set');
  test.setTimeout(420_000); // first compile of 7 new routes in dev
  const run = Date.now().toString(36).toUpperCase();
  const code = `E2E-ACC-${run}`;
  const supCode = `SA-${run}`.slice(0, 20);
  const supplierName = `Pabrik Keuangan ${run}`;

  // Setup through the API: a matched supplier invoice ready to pay.
  await login(page, admin.username, admin.password);
  const cats = await call<{ id: string; code: string }[]>(page, 'GET', '/catalog/categories');
  const prod = await call<{ id: string }>(page, 'POST', '/products', { code, name: `Kecap E2E ${run}`, categoryId: cats.find((c) => c.code === 'UMUM')!.id, baseUom: 'PCS' });
  const sup = await call<{ id: string }>(page, 'POST', '/partners', { code: supCode, name: supplierName, isCustomer: false, isSupplier: true, supplier: { paymentTermDays: 5, leadTimeDays: 1 } });
  const whs = await call<{ id: string; code: string }[]>(page, 'GET', '/inventory/warehouses');
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const po = await call<{ id: string; docNo: string; version: number }>(page, 'POST', '/purchasing/orders', { supplierId: sup.id, warehouseId: whs.find((w) => w.code === 'GD-CKR')!.id, orderDate: today, lines: [{ productId: prod.id, uomCode: 'PCS', qty: '20', price: '12500' }] });
  await call(page, 'POST', `/purchasing/orders/${po.id}/submit`, { version: po.version });
  const ops = await as(browser, 'manajer.ops');
  await approveVia(ops.page, 'PO', po.docNo);
  await ops.ctx.close();
  type Order = { id: string; status: string; lines: { id: string }[] };
  let order: Order | undefined;
  await expect(async () => {
    order = await call<Order>(page, 'GET', `/purchasing/orders/${po.id}`);
    expect(order.status).toBe('APPROVED');
  }).toPass({ timeout: 30_000 });
  const gr = await call<{ lines: { id: string }[] }>(page, 'POST', '/purchasing/receipts', { orderId: po.id, lines: [{ orderLineId: order!.lines[0]!.id, qtyAccepted: '20' }] });
  const inv = await call<{ status: string; total: string }>(page, 'POST', '/purchasing/invoices', { supplierId: sup.id, supplierInvoiceNo: `INV-${run}`, invoiceDate: today, lines: [{ receiptLineId: gr.lines[0]!.id, qty: '20', netPrice: '12500' }] });
  expect(inv.status).toBe('READY');

  // 1) Finance staff: the invoice is in the due list (≤ 7 days) → pay it with a transfer fee.
  const fs = await as(browser, 'staf.keuangan');
  await expect(async () => {
    await fs.page.goto('/accounting/payables');
    await fs.page.getByRole('combobox', { name: 'Supplier' }).click();
    await fs.page.getByRole('option', { name: new RegExp(supCode) }).click();
    await expect(fs.page.getByRole('checkbox', { name: `Pilih INV-${run}` })).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 90_000 });
  await fs.page.getByRole('checkbox', { name: `Pilih INV-${run}` }).check();
  await fs.page.getByRole('button', { name: 'Bayar 1 tagihan' }).click();
  const dlg = fs.page.getByRole('dialog');
  await dlg.getByRole('combobox', { name: 'Dibayar dari' }).click();
  await fs.page.getByRole('option', { name: /BCA Operasional/ }).click();
  await expect(dlg.getByLabel(`Dibayar INV-${run}`)).toHaveValue(String(Number(inv.total)));
  await dlg.getByLabel('Biaya transfer').fill('6500');
  await fs.page.screenshot({ path: info.outputPath('payment-form.png') });
  await dlg.getByRole('button', { name: 'Ajukan pembayaran' }).click();
  await expect(fs.page.getByText(/menunggu approval Manajer Keuangan/)).toBeVisible();

  // 2) Finance manager approves on the phone.
  const fm = await as(browser, 'manajer.keuangan', true);
  await fm.page.goto('/approvals');
  const card = fm.page.getByRole('listitem').filter({ hasText: supplierName });
  await card.getByRole('button', { name: 'Setujui' }).click();
  await expect(fm.page.getByRole('status').first()).toBeVisible();
  await fm.page.screenshot({ path: info.outputPath('approve-payment-mobile.png') });

  // 3) The payment is posted; the invoice is paid.
  await expect(async () => {
    await fs.page.goto('/accounting/payments');
    await expect(fs.page.getByRole('row').filter({ hasText: supplierName }).getByText('Diposting')).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });

  // 4) A small cash expense (< Rp 5 jt) posts at once.
  await fs.page.goto('/accounting/cash');
  await fs.page.getByRole('button', { name: '+ Kas keluar' }).click();
  const cv = fs.page.getByRole('dialog');
  await cv.getByRole('combobox', { name: 'Keluar dari rekening' }).click();
  await fs.page.getByRole('option', { name: /Kas Kantor Pusat/ }).click();
  await cv.getByLabel('Keterangan').fill(`Listrik E2E ${run}`);
  await cv.getByRole('combobox', { name: 'Akun baris 1' }).click();
  await fs.page.getByRole('option', { name: /6-1300/ }).click();
  await cv.getByLabel('Nilai baris 1').fill('750000');
  await cv.getByRole('button', { name: 'Simpan' }).click();
  await expect(fs.page.getByText(/diposting \(Rp 750\.000\)/)).toBeVisible();
  await fs.ctx.close();

  // 5) Accountant: P/L per branch, the payment journal, the close checklist.
  const ac = await as(browser, 'akuntan');
  await ac.page.goto('/accounting/reports');
  await ac.page.getByRole('checkbox', { name: 'Per cabang' }).check();
  await expect(ac.page.getByRole('columnheader', { name: 'HO' })).toBeVisible({ timeout: 60_000 });
  await expect(ac.page.getByText('Laba (rugi) bersih')).toBeVisible();
  await ac.page.screenshot({ path: info.outputPath('profit-loss-branches.png'), fullPage: true });
  await ac.page.getByRole('tab', { name: 'Neraca', exact: true }).click();
  await expect(ac.page.getByText('Seimbang', { exact: true })).toBeVisible({ timeout: 30_000 });
  await ac.page.goto('/accounting/journals');
  await ac.page.getByLabel('Cari jurnal').fill(supplierName);
  await ac.page.getByRole('row').filter({ hasText: 'Pembayaran supplier' }).first().getByRole('button').click();
  await expect(ac.page.getByRole('dialog').getByText('Utang Usaha')).toBeVisible();
  await expect(ac.page.getByRole('dialog').getByText('Beban Administrasi Bank')).toBeVisible();
  await ac.page.screenshot({ path: info.outputPath('payment-journal.png') });
  await ac.page.goto('/accounting/periods');
  await expect(ac.page.getByRole('list', { name: 'Checklist tutup buku' })).toBeVisible({ timeout: 60_000 });
  await expect(ac.page.getByText('Persediaan buku besar = nilai buku stok')).toBeVisible();
  await ac.page.screenshot({ path: info.outputPath('period-checklist.png'), fullPage: true });
  await ac.ctx.close();

  // 6) The finance manager's dashboard shows the finance strip.
  await fm.page.goto('/dashboard');
  await expect(fm.page.getByRole('heading', { name: 'Keuangan' })).toBeVisible({ timeout: 60_000 });
  await fm.page.screenshot({ path: info.outputPath('dashboard-finance-mobile.png'), fullPage: true });
  await fm.ctx.close();
});
