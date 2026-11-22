import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

// M7b POS offline (spec m7b-pos-offline, ADR-025/028): pack & service worker → internet off → reload →
// cashier PIN → day, session, receipts (discount with the store head's PIN, QRIS), return, close →
// internet on → sync → the store head sees it all in the back-office.
const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };
const demoPassword = process.env.SEED_DEMO_PASSWORD ?? '';
const shots = process.env.PROFILE_SHOTS;
const HEAD_PIN = '730519';
const CASHIER_PIN = '284617';
const prodBuild = !!process.env.E2E_BASE_URL;
const RUN = `O${Date.now().toString(36).toUpperCase().slice(-4)}`;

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
async function as(browser: Browser, username: string, home?: RegExp, register = false): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 820 }, locale: 'id-ID' });
  await ctx.addInitScript((sw) => {
    (window as unknown as { __printed: number }).__printed = 0;
    window.print = () => {
      (window as unknown as { __printed: number }).__printed += 1;
    };
    // The dev server registers the /pos service worker only on request (production always does).
    if (sw) localStorage.setItem('vantor.pos.sw', '1');
  }, register);
  const page = await ctx.newPage();
  await login(page, username, username === admin.username ? admin.password : demoPassword, home);
  return { ctx, page };
}
/** Is the offline pack in this browser's IndexedDB (without creating the database)? */
const hasPack = (page: Page) =>
  page.evaluate(async () => {
    if (!(await indexedDB.databases()).some((d) => d.name === 'vantor-pos')) return false;
    return new Promise<boolean>((res) => {
      const r = indexedDB.open('vantor-pos');
      r.onsuccess = () => {
        try {
          const g = r.result.transaction('kv').objectStore('kv').get('pack');
          g.onsuccess = () => {
            res(!!g.result);
            r.result.close();
          };
          g.onerror = () => res(false);
        } catch {
          res(false);
        }
      };
      r.onerror = () => res(false);
    });
  });

test('POS offline: muat ulang tanpa internet → PIN kasir → jual, retur, tutup → sinkron → Perlu dicek kosong', async ({ browser }) => {
  test.skip(!admin.password || !demoPassword, 'SEED_ADMIN_PASSWORD / SEED_DEMO_PASSWORD not set');
  test.setTimeout(900_000);
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

  // Admin: a product with a barcode & RETAIL price, and a cashier of this run.
  const adm = await as(browser, admin.username);
  const cat = (await call<{ id: string }[]>(adm.page, 'GET', '/catalog/categories')).body;
  const barcode = `898${Date.now().toString().slice(-10)}`;
  const p = await call<{ id: string }>(adm.page, 'POST', '/products', { code: `E2O-${RUN}`, name: `Roti Tawar ${RUN}`, categoryId: cat[0]!.id, baseUom: 'PCS', barcode });
  expect(p.ok, JSON.stringify(p.body)).toBe(true);
  const retail = (await call<{ id: string; code: string }[]>(adm.page, 'GET', '/pricing/lists')).body.find((l) => l.code === 'RETAIL')!;
  expect((await call(adm.page, 'PUT', '/pricing/prices', { priceListId: retail.id, productId: p.body.id, uomCode: 'PCS', minQty: '1', price: '12500', validFrom: today })).ok).toBe(true);
  const roles = (await call<{ id: string; code: string }[]>(adm.page, 'GET', '/roles')).body;
  const branches = (await call<{ id: string; code: string }[]>(adm.page, 'GET', '/branches')).body;
  const cashier = `kasir.off${RUN.toLowerCase()}`;
  const fullName = `Kasir Offline ${RUN}`;
  expect((await call(adm.page, 'POST', '/users', { username: cashier, fullName, password: demoPassword, roleIds: [roles.find((r) => r.code === 'CASHIER')!.id], branchIds: [branches.find((b) => b.code === 'TK-BKS')!.id] })).ok).toBe(true);
  await adm.ctx.close();

  // Store head: PIN, a terminal of this run, its activation code.
  const head = await as(browser, 'kepala.toko');
  expect((await call(head.page, 'PUT', '/me/pin', { currentPassword: demoPassword, pin: HEAD_PIN, pinConfirm: HEAD_PIN })).ok).toBe(true);
  const stores = (await call<{ id: string; code: string; warehouses: { id: string }[] }[]>(head.page, 'GET', '/store/stores')).body;
  const bks = stores.find((s) => s.code === 'TK-BKS')!;
  const t = await call<{ id: string }>(head.page, 'POST', '/store/terminals', { code: `E2O-${RUN}`, name: `Kasir Offline ${RUN}`, warehouseId: bks.warehouses[0]!.id, receiptWidth: 80 });
  expect(t.ok, JSON.stringify(t.body)).toBe(true);
  const act = await call<{ activationCode: string }>(head.page, 'POST', `/store/terminals/${t.body.id}/activation`);

  // Cashier: own PIN (Q4 C), activate the device; the pack and the service worker are saved.
  const k = await as(browser, cashier, /\/pos/, true);
  const page = k.page;
  expect((await call(page, 'PUT', '/me/pin', { currentPassword: demoPassword, pin: CASHIER_PIN, pinConfirm: CASHIER_PIN })).ok).toBe(true);
  await page.getByLabel('Kode terminal').fill(`E2O-${RUN}`);
  await page.getByLabel('Kode aktivasi').fill(act.body.activationCode);
  await page.getByRole('button', { name: 'Aktifkan' }).click();
  await expect(page.getByRole('button', { name: /Buka hari/ })).toBeVisible();
  await expect.poll(() => hasPack(page), { timeout: 60_000 }).toBe(true);
  // The worker is active once registered; this page came from /login by a client-side navigation, so
  // it is controlled only after a real load of /pos.
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration('/pos'))?.active?.state), { timeout: 60_000 }).toBe('activated');
  await page.reload(); // now controlled by the service worker, which keeps /pos and its files
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 60_000 }).toBe(true);
  await expect(page.getByRole('button', { name: /Buka hari/ })).toBeVisible();
  await expect(page.getByTestId('sync-status')).toHaveText(/Online/);

  // ── Internet off; the PC "restarts" (reload) ──
  await k.ctx.setOffline(true);
  // A production build reopens /pos from the service worker after a "restart" (reload). The dev server's
  // client waits for the dev server before hydrating, so in dev the register goes offline in place.
  if (prodBuild) await page.reload();
  await expect(page.getByRole('heading', { name: 'Masuk kasir (offline)' })).toBeVisible({ timeout: 60_000 });
  await page.getByLabel('Kasir', { exact: true }).selectOption({ label: `${fullName} (${cashier})` });
  await page.getByLabel('PIN kasir').fill('111111');
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'PIN salah (sisa 4 percobaan)' })).toBeVisible();
  await page.getByLabel('PIN kasir').fill(CASHIER_PIN);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await page.getByRole('button', { name: /Buka hari/ }).click();
  await page.getByLabel('Jumlah pecahan Rp 100.000').fill('3');
  await page.getByLabel('Jumlah pecahan Rp 50.000').fill('4');
  await page.getByRole('button', { name: /Buka sesi/ }).click();

  // Receipt 1: 3 × 12.500, 8 % discount (store head PIN at payment) → 38.295, cash 40.000.
  const scan = page.getByLabel('Scan barcode');
  await scan.fill(`3*${barcode}`);
  await scan.press('Enter');
  await expect(page.getByTestId('till-total')).toHaveText('Rp 41.625');
  await page.keyboard.press('F8');
  await page.getByLabel('Diskon (%)').fill('8');
  await page.getByRole('button', { name: 'Terapkan' }).click();
  await expect(page.getByTestId('till-total')).toHaveText('Rp 38.295');
  if (shots) await page.screenshot({ path: `${shots}/pos-offline-till.png` });
  await page.keyboard.press('F10');
  await page.getByRole('button', { name: 'Tunai Rp 40.000' }).click();
  await page.getByRole('button', { name: 'Selesai & cetak struk' }).click();
  const approver = await page.locator('option', { hasText: '(kepala.toko)' }).getAttribute('value');
  await page.getByLabel('Penyetuju').selectOption(approver!);
  await page.getByLabel('PIN', { exact: true }).fill(HEAD_PIN);
  await page.getByRole('button', { name: 'Setujui' }).click();
  const n1 = page.getByRole('status').filter({ hasText: 'kembali Rp 1.705 · tersimpan offline' });
  await expect(n1).toBeVisible();
  const docNo = (await n1.textContent())!.split(' · ')[0]!.trim();
  expect(docNo).toBe(`E2O-${RUN}-000001`);
  // The receipt prints just after the notice.
  await expect.poll(() => page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBeGreaterThanOrEqual(1);

  // Receipt 2: QRIS with the reference from the customer's phone.
  await scan.fill(barcode);
  await scan.press('Enter');
  await page.keyboard.press('F10');
  await page.getByRole('button', { name: /^QRIS/ }).click();
  await page.getByLabel('No. referensi').fill('RRN-OFF-77');
  await page.getByRole('button', { name: 'Selesai & cetak struk' }).click();
  await expect(page.getByRole('status').filter({ hasText: `E2O-${RUN}-000002` })).toBeVisible();
  await expect(page.getByTestId('sync-status')).toHaveText(/Offline · 4 menunggu kirim/);

  // Return 1 piece of receipt 1 in cash (12.765, under the PIN threshold).
  await page.getByRole('button', { name: 'Retur', exact: true }).click();
  await page.getByLabel('Nomor struk').fill(docNo);
  await page.getByLabel(new RegExp(`Qty retur Roti Tawar ${RUN}`)).fill('1');
  await page.getByLabel('Alasan retur').fill('Kemasan sobek');
  await page.getByRole('button', { name: /Simpan retur · Rp 12.765/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'dikembalikan tunai' })).toBeVisible();

  // Close: 500.000 + 38.295 − 12.765 = 525.530; counted 525.500 → −30.
  await page.getByRole('button', { name: 'Tutup sesi' }).click();
  for (const [d, n] of [['100.000', '5'], ['20.000', '1'], ['5.000', '1'], ['500', '1']] as const) {
    await page.getByLabel(`Jumlah pecahan Rp ${d}`).last().fill(n);
  }
  await page.getByRole('button', { name: /Tutup sesi · dihitung Rp 525.500/ }).click();
  // The next cashier (here: the same) signs in again with the PIN and closes the day.
  await page.getByLabel('Kasir', { exact: true }).selectOption({ label: `${fullName} (${cashier})` });
  await page.getByLabel('PIN kasir').fill(CASHIER_PIN);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await page.getByRole('button', { name: 'Tutup hari' }).click();
  await expect(page.getByText(/ditutup offline/)).toBeVisible();
  await expect(page.getByTestId('sync-status')).toHaveText(/7 menunggu kirim/);
  if (shots) await page.screenshot({ path: `${shots}/pos-offline-queue.png` });

  // ── Internet back: the queue goes out by itself ──
  await k.ctx.setOffline(false);
  await expect(page.getByTestId('sync-status')).toHaveText(/^Online$/, { timeout: 90_000 });

  // Store head: the offline session is closed with its journal, the receipts are there, nothing to check.
  type S = { data: { id: string; docNo: string; status: string; variance: string | null; sales: number; terminal: { code: string } }[] };
  const sessions = await call<S>(head.page, 'GET', `/store/sessions?branchId=${bks.id}&pageSize=50`);
  const mine = sessions.body.data.find((s) => s.terminal.code === `E2O-${RUN}`)!;
  expect(mine).toMatchObject({ status: 'CLOSED', variance: '-30.00', sales: 2 });
  const sales = await call<{ data: { docNo: string; total: string }[] }>(head.page, 'GET', `/store/sales?branchId=${bks.id}&q=E2O-${RUN}`);
  expect(sales.body.data.map((s) => [s.docNo, s.total]).sort()).toEqual([
    [`E2O-${RUN}-000001`, '38295.00'],
    [`E2O-${RUN}-000002`, '13875.00'],
  ]);
  const issues = await call<{ data: { terminal: { code: string } }[] }>(head.page, 'GET', `/store/sync-issues?branchId=${bks.id}&status=OPEN&pageSize=100`);
  expect(issues.body.data.filter((x) => x.terminal.code === `E2O-${RUN}`)).toEqual([]);
  // 2 receipts + 1 return used numbers 1–3 of the 500 block (POS-R20).
  const term = (await call<{ id: string; numbersLeft: number | null; queueReported: number }[]>(head.page, 'GET', `/store/terminals?branchId=${bks.id}`)).body.find((x) => x.id === t.body.id)!;
  expect(term).toMatchObject({ numbersLeft: 497, queueReported: 0 });
  await head.page.goto('/store/terminals');
  if (shots) await head.page.screenshot({ path: `${shots}/pos-offline-terminals.png`, fullPage: true });
  await head.page.goto('/store/sessions?tab=issues');
  await expect(head.page.getByText(/Transaksi dari kasir offline yang tidak cocok/)).toBeVisible();
  await k.ctx.close();
  await head.ctx.close();
});
