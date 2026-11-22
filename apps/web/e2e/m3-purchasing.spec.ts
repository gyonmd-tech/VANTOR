import { expect, test, type Browser, type Page } from '@playwright/test';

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

async function choose(scope: Page | ReturnType<Page['getByRole']>, page: Page, combobox: string | RegExp, option: RegExp) {
  await scope.getByRole('combobox', { name: combobox }).click();
  await page.getByRole('option', { name: option }).click();
}

/** The operations manager approves on a phone (approval rule PO level 1). */
async function approveOnPhone(browser: Browser, title: string) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'id-ID' });
  const page = await ctx.newPage();
  await login(page, 'manajer.ops', demoPassword);
  await page.goto('/approvals');
  const card = page.getByRole('listitem').filter({ hasText: title });
  await card.getByRole('button', { name: 'Setujui' }).click();
  await expect(page.getByRole('status').first()).toBeVisible();
  await ctx.close();
}

test('Purchasing: permintaan → PO → approval → terima (karantina) → retur → tagihan', async ({ page, browser }, info) => {
  test.skip(!admin.password || !demoPassword, 'SEED_ADMIN_PASSWORD / SEED_DEMO_PASSWORD not set');
  test.setTimeout(300_000); // many dev-server routes; the full suite runs under load
  const run = Date.now().toString(36).toUpperCase();
  const code = `E2E-PUR-${run}`;
  const supplierName = `Pabrik E2E ${run}`;

  await login(page, admin.username, admin.password);
  // Setup: a product and a supplier (2% over-delivery tolerance).
  const cats = await call<{ id: string; code: string }[]>(page, 'GET', '/catalog/categories');
  await call(page, 'POST', '/products', { code, name: `Teh Botol E2E ${run}`, categoryId: cats.find((c) => c.code === 'UMUM')!.id, baseUom: 'PCS' });
  await call(page, 'POST', '/partners', { code: `SUP-${run}`.slice(0, 20), name: supplierName, isCustomer: false, isSupplier: true, supplier: { paymentTermDays: 30, leadTimeDays: 3, overReceiptPct: '2' } });

  // 1) Request from the DC.
  await page.goto('/purchasing/requests');
  await page.getByRole('button', { name: '+ Permintaan' }).click();
  const prDialog = page.getByRole('dialog');
  await choose(prDialog, page, 'Gudang', /^GD-CKR/);
  await prDialog.getByLabel('Tambah barang').fill(code);
  await prDialog.getByRole('button', { name: new RegExp(code) }).click();
  await prDialog.getByLabel(`Qty ${code}`).fill('5');
  await prDialog.getByRole('button', { name: 'Simpan & ajukan' }).click();
  await expect(page.getByText(/diajukan ke Purchasing/)).toBeVisible();

  // 2) Merge into a PO, price it, submit.
  await page.goto('/purchasing/orders');
  await page.getByRole('button', { name: 'Gabung permintaan' }).click();
  const merge = page.getByRole('dialog');
  await choose(merge, page, 'Gudang', /^GD-CKR/);
  await choose(merge, page, 'Supplier', new RegExp(supplierName));
  await merge.getByRole('checkbox', { name: new RegExp(code) }).check();
  await merge.getByRole('button', { name: /Buat draf PO/ }).click();
  await expect(page).toHaveURL(/\/purchasing\/orders\/[0-9a-f-]{36}/, { timeout: 90_000 });
  await page.getByLabel(`Harga ${code}`).fill('10000');
  await page.getByLabel(`Diskon 1 ${code}`).fill('10');
  await expect(page.getByRole('cell', { name: 'Rp 45.000' })).toBeVisible(); // 5 × 9.000
  await page.getByRole('button', { name: 'Simpan & ajukan approval' }).click();
  await expect(page.getByText('Menunggu approval').first()).toBeVisible();

  await approveOnPhone(browser, supplierName);
  await expect(async () => {
    await page.reload();
    await expect(page.getByRole('link', { name: 'Terima barang' })).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });

  // 3) Receive: 4 good + 1 damaged to quarantine (phone layout).
  await page.getByRole('link', { name: 'Terima barang' }).click();
  await expect(page).toHaveURL(/\/purchasing\/receipts\/new\?orderId=/, { timeout: 90_000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel(`Diterima baik ${code}`).fill('4');
  await page.getByLabel(`Ke karantina ${code}`).fill('1');
  await page.screenshot({ path: info.outputPath('receipt-mobile.png'), fullPage: true });
  await page.getByRole('button', { name: 'Simpan penerimaan' }).click();
  await expect(page).toHaveURL(/\/purchasing\/receipts\/[0-9a-f-]{36}/, { timeout: 90_000 });
  await page.setViewportSize({ width: 1280, height: 800 });

  // 4) Return the damaged one from quarantine.
  await page.getByRole('button', { name: 'Retur ke supplier' }).click();
  const ret = page.getByRole('dialog');
  await ret.getByLabel(`Qty retur ${code}`).fill('1');
  await ret.getByRole('button', { name: 'Buat retur' }).click();
  await expect(page.getByText(/diposting — stok keluar/)).toBeVisible();

  // 5) Invoice at +3%: needs the finance manager.
  await page.goto('/purchasing/invoices');
  await page.getByRole('button', { name: '+ Tagihan' }).click();
  const inv = page.getByRole('dialog');
  await choose(inv, page, 'Supplier', new RegExp(supplierName));
  await inv.getByLabel('No. tagihan supplier').fill(`INV-${run}`);
  await inv.getByRole('checkbox', { name: new RegExp(`Teh Botol E2E ${run}`) }).check();
  await inv.getByLabel(`Harga tagihan ${code}`).fill('9270');
  await expect(inv.getByText('+3.0%')).toBeVisible();
  await page.screenshot({ path: info.outputPath('invoice-match.png') });
  await inv.getByRole('button', { name: 'Simpan tagihan' }).click();
  await expect(page.getByText(/menunggu approval Manajer Keuangan/)).toBeVisible();

  // 6) Dashboard shows purchasing.
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Pembelian' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('dashboard-purchasing.png'), fullPage: true });
});
