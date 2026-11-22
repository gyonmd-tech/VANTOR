import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

// M7a POS kasir (spec m7-pos): activation → day & session → scan, discount with PIN, pay → return to voucher
// → cash drop → close session (count) → Z. Next.js keeps routes mounted: query by role/label.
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
  // The register prints with window.print(): count calls instead of opening a dialog.
  await ctx.addInitScript(() => {
    (window as unknown as { __printed: number }).__printed = 0;
    window.print = () => {
      (window as unknown as { __printed: number }).__printed += 1;
    };
  });
  const page = await ctx.newPage();
  await login(page, username, username === admin.username ? admin.password : demoPassword, home);
  return { ctx, page };
}

test('POS: aktivasi → buka sesi → scan, diskon PIN, bayar → retur ke voucher → ambil uang → tutup sesi & hari', async ({ browser }) => {
  test.skip(!admin.password || !demoPassword, 'SEED_ADMIN_PASSWORD / SEED_DEMO_PASSWORD not set');
  test.setTimeout(420_000);
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

  // Admin: a product with a barcode and a RETAIL price (stores may sell into negative stock).
  const adm = await as(browser, admin.username);
  const cat = (await call<{ data: { id: string; code: string }[] }>(adm.page, 'GET', '/catalog/categories')).body;
  const categoryId = (cat as unknown as { id: string }[])[0]?.id ?? cat.data?.[0]?.id;
  const barcode = `899${Date.now().toString().slice(-10)}`;
  const p = await call<{ id: string }>(adm.page, 'POST', '/products', { code: `E2E-${RUN}`, name: `Susu UHT E2E ${RUN}`, categoryId, baseUom: 'PCS', barcode });
  expect(p.ok, JSON.stringify(p.body)).toBe(true);
  const retail = (await call<{ id: string; code: string }[]>(adm.page, 'GET', '/pricing/lists')).body.find((l) => l.code === 'RETAIL')!;
  expect((await call(adm.page, 'PUT', '/pricing/prices', { priceListId: retail.id, productId: p.body.id, uomCode: 'PCS', minQty: '1', price: '12500', validFrom: today })).ok).toBe(true);
  // A cashier of its own per run (no leftovers of earlier runs: one open session per cashier, POS-R01).
  const roles = (await call<{ id: string; code: string }[]>(adm.page, 'GET', '/roles')).body;
  const branches = (await call<{ id: string; code: string }[]>(adm.page, 'GET', '/branches')).body;
  const cashier = `kasir.e2e${RUN.toLowerCase()}`;
  const u = await call(adm.page, 'POST', '/users', { username: cashier, fullName: `Kasir E2E ${RUN}`, password: demoPassword, roleIds: [roles.find((r) => r.code === 'CASHIER')!.id], branchIds: [branches.find((b) => b.code === 'TK-BKS')!.id] });
  expect(u.ok, JSON.stringify(u.body)).toBe(true);
  await adm.ctx.close();

  // Store head: PIN + a fresh terminal for this run + its activation code.
  const head = await as(browser, 'kepala.toko');
  expect((await call(head.page, 'PUT', '/me/pin', { currentPassword: demoPassword, pin: PIN, pinConfirm: PIN })).ok).toBe(true);
  const stores = (await call<{ id: string; code: string; warehouses: { id: string; code: string }[] }[]>(head.page, 'GET', '/store/stores')).body;
  const bks = stores.find((s) => s.code === 'TK-BKS')!;
  const t = await call<{ id: string; code: string }>(head.page, 'POST', '/store/terminals', { code: `E2E-${RUN}`, name: `Kasir E2E ${RUN}`, warehouseId: bks.warehouses[0]!.id, receiptWidth: 80 });
  expect(t.ok, JSON.stringify(t.body)).toBe(true);
  const act = await call<{ activationCode: string }>(head.page, 'POST', `/store/terminals/${t.body.id}/activation`);

  // Cashier: a cashier-only account lands on /pos and activates this device.
  const k = await as(browser, cashier, /\/pos/);
  const page = k.page;
  await page.getByLabel('Kode terminal').fill(`E2E-${RUN}`);
  await page.getByLabel('Kode aktivasi').fill(act.body.activationCode);
  await page.getByRole('button', { name: 'Aktifkan' }).click();
  await page.getByRole('button', { name: /Buka hari/ }).click();
  await page.getByLabel('Jumlah pecahan Rp 100.000').fill('3');
  await page.getByLabel('Jumlah pecahan Rp 50.000').fill('4');
  await expect(page.getByTestId('count-total')).toHaveText('Rp 500.000');
  await page.getByRole('button', { name: /Buka sesi/ }).click();

  // Scan twice (same barcode adds up), F8 discount 8% → PIN.
  const scan = page.getByLabel('Scan barcode');
  await scan.fill(barcode);
  await scan.press('Enter');
  await scan.fill(`2*${barcode}`);
  await scan.press('Enter');
  // 3 × 12.500 = 37.500 + PPN 11% = 41.625
  await expect(page.getByTestId('till-total')).toHaveText('Rp 41.625');
  await page.keyboard.press('F8');
  await page.getByLabel('Diskon (%)').fill('8');
  await page.getByRole('button', { name: 'Minta PIN & terapkan' }).click();
  await page.getByLabel('Username atasan').fill('kepala.toko');
  await page.getByLabel('PIN atasan').fill(PIN);
  await page.getByRole('button', { name: 'Setujui' }).click();
  // 37.500 × 0,92 = 34.500 + 11% = 38.295
  await expect(page.getByTestId('till-total')).toHaveText('Rp 38.295');
  if (shots) await page.screenshot({ path: `${shots}/pos-register.png` });

  // Pay in the right panel (F10): a quick cash button.
  await page.keyboard.press('F10');
  await page.getByRole('button', { name: 'Tunai Rp 40.000' }).click();
  await expect(page.getByTestId('pay-change')).toHaveText('Rp 1.705');
  if (shots) await page.screenshot({ path: `${shots}/pos-pay.png` });
  await page.getByRole('button', { name: 'Selesai & cetak struk' }).click();
  const notice = page.getByRole('status').filter({ hasText: 'kembali Rp 1.705' });
  await expect(notice).toBeVisible();
  const docNo = (await notice.textContent())!.split(' · ')[0]!.trim();
  expect(await page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBeGreaterThanOrEqual(1);

  // Return 1 PCS (damaged) as a store voucher.
  await page.getByRole('button', { name: 'Retur', exact: true }).click();
  await page.getByLabel('Nomor struk').fill(docNo);
  await page.getByRole('button', { name: 'Cari struk' }).click();
  await page.getByLabel(/Qty retur Susu UHT/).fill('1');
  await page.getByLabel(/Kondisi Susu UHT/).selectOption('DAMAGED');
  await page.getByLabel('Alasan retur').fill('Kemasan bocor');
  await page.getByRole('button', { name: 'Voucher toko' }).click();
  await page.getByRole('button', { name: 'Simpan retur & cetak' }).click();
  await expect(page.getByRole('status').filter({ hasText: /Retur .* voucher V-/ })).toBeVisible();

  // Cash drop 100.000 with the store head's PIN.
  await page.getByRole('button', { name: 'Uang laci' }).click();
  await page.getByLabel('Nominal').fill('100000');
  await page.getByRole('button', { name: 'Minta PIN & simpan' }).click();
  await page.getByLabel('Username atasan').fill('kepala.toko');
  await page.getByLabel('PIN atasan').fill(PIN);
  await page.getByRole('button', { name: 'Setujui' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Ambil ke brankas Rp 100.000 tercatat.' })).toBeVisible();

  // Close the session: float 500.000 + cash 38.295 (40.000 − 1.705 change) − drop 100.000 = 438.295; counted 438.200 → −95.
  await page.getByRole('button', { name: 'Tutup sesi' }).click();
  for (const [d, n] of [['100.000', '4'], ['20.000', '1'], ['10.000', '1'], ['5.000', '1'], ['2.000', '1'], ['1.000', '1'], ['200', '1']] as const) {
    await page.getByLabel(`Jumlah pecahan Rp ${d}`).last().fill(n);
  }
  await page.getByRole('button', { name: /Tutup sesi · dihitung Rp 438.200/ }).click();
  await expect(page.getByTestId('session-variance').first()).toHaveText('-Rp 95');
  if (shots) await page.screenshot({ path: `${shots}/pos-close.png` });
  await page.getByRole('button', { name: 'Selesai' }).click();
  await page.getByRole('button', { name: 'Tutup hari (laporan Z)' }).click();
  await expect(page.getByRole('heading', { name: new RegExp(`Laporan Z · E2E-${RUN}`) })).toBeVisible();

  // Store head: the session is in the back-office; the dashboard shows the store strip.
  await head.page.goto('/store/sessions');
  await expect(head.page.getByRole('cell', { name: `E2E-${RUN}` }).first()).toBeVisible();
  if (shots) await head.page.screenshot({ path: `${shots}/pos-store-sessions.png`, fullPage: true });
  await head.page.goto('/dashboard');
  await expect(head.page.getByText('Penjualan hari ini')).toBeVisible();
  await k.ctx.close();
  await head.ctx.close();
});
