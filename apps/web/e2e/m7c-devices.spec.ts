import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

// M7c POS devices (spec m7c-pos-devices): simulators for printer/drawer, scale & EDC, the customer display window,
// weighed barcodes, a return without a receipt and the Kontrol kasir report.
const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };
const demoPassword = process.env.SEED_DEMO_PASSWORD ?? '';
const shots = process.env.PROFILE_SHOTS;
const PIN = '730519';
const RUN = Date.now().toString(36).toUpperCase().slice(-5);

async function login(page: Page, username: string, password: string, home: RegExp = /\/(dashboard|start|inventory|products|purchasing|sales|distribution|store|accounting|analytics|office|admin|hrd|absensi|pos)(\/|\?|$)/) {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await expect(page).toHaveURL(home, { timeout: 90_000 });
}
async function call<T>(page: Page, method: 'GET' | 'POST' | 'PUT', url: string, data?: object): Promise<{ ok: boolean; status: number; body: T }> {
  const csrf = (await page.context().cookies()).find((c) => c.name === 'csrf')?.value ?? '';
  const res = await page.request.fetch(`/api/v1${url}`, { method, headers: { 'x-csrf-token': csrf }, data });
  return { ok: res.ok(), status: res.status(), body: (await res.json().catch(() => null)) as T };
}
async function as(browser: Browser, username: string, home?: RegExp): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 820 }, locale: 'id-ID' });
  const page = await ctx.newPage();
  await login(page, username, username === admin.username ? admin.password : demoPassword, home);
  return { ctx, page };
}
/** EAN-13 check digit (as printed by the scale). */
function ean13(first12: string): string {
  const sum = [...first12].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return first12 + String((10 - (sum % 10)) % 10);
}

test('POS perangkat: layar pelanggan, timbangan & barcode timbang, EDC, laci, retur tanpa struk, kontrol kasir', async ({ browser }) => {
  test.skip(!admin.password || !demoPassword, 'SEED_ADMIN_PASSWORD / SEED_DEMO_PASSWORD not set');
  test.setTimeout(420_000);
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

  // Admin: a barcoded item and a weighed item (PLU = its 5-digit barcode), both with RETAIL prices.
  const adm = await as(browser, admin.username);
  const cat = (await call<{ data: { id: string }[] }>(adm.page, 'GET', '/catalog/categories')).body;
  const categoryId = (cat as unknown as { id: string }[])[0]?.id ?? cat.data?.[0]?.id;
  const barcode = `898${Date.now().toString().slice(-10)}`;
  const plu = String(10000 + Math.floor(Math.random() * 89999));
  const susu = await call<{ id: string }>(adm.page, 'POST', '/products', { code: `E2D-${RUN}`, name: `Susu Perangkat ${RUN}`, categoryId, baseUom: 'PCS', barcode });
  expect(susu.ok, JSON.stringify(susu.body)).toBe(true);
  const daging = await call<{ id: string }>(adm.page, 'POST', '/products', { code: `E2W-${RUN}`, name: `Daging Timbang ${RUN}`, categoryId, baseUom: 'KG', barcode: plu, soldByWeight: true });
  expect(daging.ok, JSON.stringify(daging.body)).toBe(true);
  const retail = (await call<{ id: string; code: string }[]>(adm.page, 'GET', '/pricing/lists')).body.find((l) => l.code === 'RETAIL')!;
  expect((await call(adm.page, 'PUT', '/pricing/prices', { priceListId: retail.id, productId: susu.body.id, uomCode: 'PCS', minQty: '1', price: '12500', validFrom: today })).ok).toBe(true);
  expect((await call(adm.page, 'PUT', '/pricing/prices', { priceListId: retail.id, productId: daging.body.id, uomCode: 'KG', minQty: '1', price: '100000', validFrom: today })).ok).toBe(true);
  const roles = (await call<{ id: string; code: string }[]>(adm.page, 'GET', '/roles')).body;
  const branches = (await call<{ id: string; code: string }[]>(adm.page, 'GET', '/branches')).body;
  const cashier = `kasir.dev${RUN.toLowerCase()}`;
  const fullName = `Kasir Perangkat ${RUN}`;
  expect((await call(adm.page, 'POST', '/users', { username: cashier, fullName, password: demoPassword, roleIds: [roles.find((r) => r.code === 'CASHIER')!.id], branchIds: [branches.find((b) => b.code === 'TK-BKS')!.id] })).ok).toBe(true);
  await adm.ctx.close();

  // Store head: a terminal with simulated devices and a customer display window.
  const head = await as(browser, 'kepala.toko');
  expect((await call(head.page, 'PUT', '/me/pin', { currentPassword: demoPassword, pin: PIN, pinConfirm: PIN })).ok).toBe(true);
  const stores = (await call<{ id: string; code: string; warehouses: { id: string }[] }[]>(head.page, 'GET', '/store/stores')).body;
  const bks = stores.find((s) => s.code === 'TK-BKS')!;
  const deviceProfile = { printer: { kind: 'SIMULATOR', cut: true, drawerOnCash: true }, display: { kind: 'WINDOW' }, scale: { kind: 'SIMULATOR', baudRate: 9600 }, edc: { kind: 'SIMULATOR' } };
  const t = await call<{ id: string }>(head.page, 'POST', '/store/terminals', { code: `E2D-${RUN}`, name: `Kasir Perangkat ${RUN}`, warehouseId: bks.warehouses[0]!.id, receiptWidth: 58, deviceProfile });
  expect(t.ok, JSON.stringify(t.body)).toBe(true);
  const act = await call<{ activationCode: string }>(head.page, 'POST', `/store/terminals/${t.body.id}/activation`);

  // Cashier: activate, open the day & session.
  const k = await as(browser, cashier, /\/pos/);
  const page = k.page;
  await page.getByLabel('Kode terminal').fill(`E2D-${RUN}`);
  await page.getByLabel('Kode aktivasi').fill(act.body.activationCode);
  await page.getByRole('button', { name: 'Aktifkan' }).click();
  await page.getByRole('button', { name: /Buka hari/ }).click();
  await page.getByLabel('Jumlah pecahan Rp 100.000').fill('5');
  await page.getByRole('button', { name: /Buka sesi/ }).click();

  // The customer display opens as a second window on this PC (BroadcastChannel).
  const [display] = await Promise.all([k.ctx.waitForEvent('page'), page.getByRole('button', { name: 'Layar pelanggan' }).click()]);
  await display.waitForLoadState();
  await expect(display.getByText('Selamat datang')).toBeVisible();

  // Scan the barcoded item; the weighed item by its PLU → weigh on the (simulated) scale; then a weighed label.
  const scan = page.getByLabel('Scan barcode');
  await scan.fill(barcode);
  await scan.press('Enter');
  await expect(display.getByTestId('display-total')).toHaveText('Rp 13.875');
  await page.getByRole('button', { name: 'Simulator perangkat' }).click();
  await page.getByLabel('Berat simulator').fill('0.5');
  await scan.fill(plu);
  await scan.press('Enter');
  await expect(page.getByRole('dialog', { name: /Timbang — Daging Timbang/ })).toBeVisible();
  await page.getByRole('button', { name: /Pakai berat · Rp 50.000/ }).click();
  // Label: prefix 2 + PLU (5) + 000750 (0,750 kg, 6 digits) + check digit.
  await scan.fill(ean13(`2${plu}000750`));
  await scan.press('Enter');
  // 12.500 + 50.000 + 75.000 = 137.500 + PPN 11% = 152.625
  await expect(page.getByTestId('till-total')).toHaveText('Rp 152.625');
  await expect(display.getByTestId('display-total')).toHaveText('Rp 152.625');
  if (shots) await display.screenshot({ path: `${shots}/pos-customer-display.png` });

  // Pay cash: the receipt goes to the simulated printer and the drawer opens; the display shows the change.
  await page.keyboard.press('F10');
  await page.getByRole('button', { name: 'Tunai Rp 160.000' }).click();
  await page.getByRole('button', { name: 'Selesai & cetak struk' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'kembali Rp 7.375' })).toBeVisible();
  await expect(page.getByTestId('sim-drawer')).toBeVisible();
  await expect(page.getByTestId('sim-receipt')).toContainText('Daging Timbang');
  await expect(display.getByTestId('display-change')).toHaveText('Rp 7.375');
  if (shots) await page.screenshot({ path: `${shots}/pos-simulator.png` });

  // EDC: declined first, then approved — the reference fills itself.
  await scan.fill(barcode);
  await scan.press('Enter');
  await expect(page.getByTestId('till-total')).toHaveText('Rp 13.875');
  await page.keyboard.press('F10');
  await page.getByRole('group', { name: 'Metode bayar' }).getByRole('button', { name: /Kartu debit/ }).first().click();
  await page.getByRole('button', { name: 'Kirim ke EDC' }).click();
  await page.getByRole('button', { name: 'Tolak' }).click();
  await expect(page.getByText(/EDC: Ditolak bank/)).toBeVisible();
  await page.getByRole('button', { name: 'Kirim ke EDC' }).click();
  await page.getByRole('button', { name: 'Setujui' }).click();
  await expect(page.getByLabel('No. referensi')).toHaveValue(/^APR\d{6}/);
  await page.getByRole('button', { name: 'Selesai & cetak struk' }).click();
  await expect(page.getByRole('status').filter({ hasText: /Rp 13\.875/ })).toBeVisible();

  // Return without a receipt: lowest price of the last 30 days, store head PIN, cash.
  await page.getByRole('button', { name: 'Retur', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: 'Retur / tukar barang' });
  await dlg.getByRole('button', { name: 'Tanpa struk' }).click();
  await dlg.getByLabel('Cari barang retur').fill(`Susu Perangkat ${RUN}`);
  await dlg.getByRole('button', { name: new RegExp(`Susu Perangkat ${RUN}`) }).click();
  await expect(dlg.getByTestId('no-receipt-total')).toHaveText('Rp 12.500');
  await dlg.getByLabel('Alasan retur').fill('Struk hilang pelanggan');
  await dlg.getByRole('button', { name: 'Minta PIN & simpan retur' }).click();
  await page.getByLabel('Username atasan').fill('kepala.toko');
  await page.getByLabel('PIN atasan').fill(PIN);
  await page.getByRole('button', { name: 'Setujui' }).click();
  await expect(page.getByRole('status').filter({ hasText: /Retur .* Rp 13\.875/ })).toBeVisible();

  // A cart given up is a void; the store head sees the cashier in Kontrol kasir.
  await scan.fill(barcode);
  await scan.press('Enter');
  await expect(page.getByTestId('till-total')).toHaveText('Rp 13.875');
  await page.getByRole('button', { name: 'Batalkan' }).click();
  await head.page.goto('/store/reports?tab=cashiers');
  const row = head.page.getByRole('row').filter({ hasText: fullName });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Rincian' }).click();
  await expect(head.page.getByRole('cell', { name: 'Batal keranjang' })).toBeVisible();
  await expect(head.page.getByRole('cell', { name: 'Struk hilang pelanggan' })).toBeVisible();
  if (shots) await head.page.screenshot({ path: `${shots}/pos-control.png`, fullPage: true });
  await k.ctx.close();
  await head.ctx.close();
});
