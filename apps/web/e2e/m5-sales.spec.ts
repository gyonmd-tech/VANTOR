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

async function call<T>(page: Page, method: 'GET' | 'POST', url: string, data?: object): Promise<{ ok: boolean; status: number; body: T }> {
  const csrf = (await page.context().cookies()).find((c) => c.name === 'csrf')?.value ?? '';
  const res = await page.request.fetch(`/api/v1${url}`, { method, headers: { 'x-csrf-token': csrf }, data });
  return { ok: res.ok(), status: res.status(), body: (await res.json()) as T };
}

async function as(browser: Browser, username: string, mobile = false): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'id-ID' } : { viewport: { width: 1280, height: 800 }, locale: 'id-ID' });
  const page = await ctx.newPage();
  await login(page, username, username === admin.username ? admin.password : demoPassword);
  return { ctx, page };
}

test('Penjualan: salesman SO di HP → approval manajer → surat jalan (1 ditolak) → faktur → pelunasan', async ({ browser }, info) => {
  test.skip(!admin.password || !demoPassword, 'SEED_ADMIN_PASSWORD / SEED_DEMO_PASSWORD not set');
  test.setTimeout(480_000); // first compile of the sales routes in dev

  // Find one of salesman.1's customers and a product with a wholesale price and stock (seed-sales data).
  const sm = await as(browser, 'salesman.1', true);
  const me = (await call<{ id: string }>(sm.page, 'GET', '/auth/me')).body;
  const customers = (await call<{ data: { id: string; code: string; name: string; customer: { salesman: { id: string } | null } | null }[] }>(sm.page, 'GET', '/partners?role=customer&pageSize=200')).body.data.filter((c) => c.customer?.salesman?.id === me.id);
  test.skip(customers.length === 0, 'Jalankan uv run seed-sales dulu (pelanggan salesman.1)');
  const whs = (await call<{ id: string; code: string }[]>(sm.page, 'GET', '/inventory/warehouses')).body;
  const wh = whs.find((w) => w.code === 'GD-CKR')!;
  const stock = (await call<{ data: { product: { id: string; code: string } ; qtyOnHand: string }[] }>(sm.page, 'GET', `/inventory/stock?warehouseId=${wh.id}&pageSize=200`)).body.data.filter((s) => Number(s.qtyOnHand) > 500);
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  let pick: { customer: (typeof customers)[number]; code: string; uom: string } | null = null;
  for (const c of customers.slice(0, 5)) {
    for (const s of stock.slice(0, 40)) {
      const prod = (await call<{ uoms: { uomCode: string; factorToBase: string }[]; baseUom: string }>(sm.page, 'GET', `/products/${s.product.id}`)).body;
      const uom = [...prod.uoms].sort((a, b) => Number(b.factorToBase) - Number(a.factorToBase))[0]?.uomCode ?? prod.baseUom;
      const p = await call(sm.page, 'POST', '/sales/orders/preview', { customerId: c.id, warehouseId: wh.id, orderDate: today, lines: [{ productId: s.product.id, uomCode: uom, qty: '2', discPct: '0' }] });
      if (p.ok) {
        pick = { customer: c, code: s.product.code, uom };
        break;
      }
    }
    if (pick) break;
  }
  test.skip(!pick, 'Tidak ada produk berharga grosir dengan stok');

  // 1) Salesman on the phone: SO with a 7% discount (> 2% authority) → approval.
  await sm.page.goto('/sales/orders/new');
  await sm.page.getByRole('combobox', { name: 'Pelanggan' }).click();
  await sm.page.getByRole('option', { name: new RegExp(pick!.customer.code) }).click();
  await sm.page.getByRole('combobox', { name: 'Dikirim dari' }).click();
  await sm.page.getByRole('option', { name: /GD-CKR/ }).click();
  await sm.page.getByPlaceholder('Scan atau cari produk…').fill(pick!.code);
  await sm.page.getByRole('button', { name: new RegExp(pick!.code) }).click();
  await sm.page.getByRole('combobox', { name: `Satuan ${pick!.code}` }).click();
  await sm.page.getByRole('option', { name: pick!.uom, exact: true }).click();
  await sm.page.getByLabel(`Qty ${pick!.code}`).fill('2');
  await sm.page.getByLabel(`Diskon ${pick!.code}`).fill('7');
  await expect(sm.page.getByRole('list', { name: 'Alasan approval' })).toContainText('Diskon di atas wewenang', { timeout: 60_000 });
  await sm.page.screenshot({ path: info.outputPath('so-mobile.png'), fullPage: true });
  await sm.page.getByRole('button', { name: 'Simpan & ajukan approval' }).click();
  await expect(sm.page).toHaveURL(/\/sales\/orders\/[0-9a-f-]{36}/, { timeout: 90_000 });
  await expect(sm.page.getByText('Menunggu approval').first()).toBeVisible();
  const soUrl = sm.page.url();
  await sm.ctx.close();

  // 2) Sales manager approves on the phone.
  const mgr = await as(browser, 'manajer.sales', true);
  await mgr.page.goto('/approvals');
  await mgr.page.getByRole('listitem').filter({ hasText: pick!.customer.name }).first().getByRole('button', { name: 'Setujui' }).click();
  await expect(mgr.page.getByRole('status').first()).toBeVisible();

  // 3) Warehouse head: delivery, depart, customer accepts 1 of 2.
  const gh = await as(browser, 'kepala.gudang');
  await expect(async () => {
    await gh.page.goto(soUrl);
    await expect(gh.page.getByRole('button', { name: '+ Surat jalan' })).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 90_000 });
  await gh.page.getByRole('button', { name: '+ Surat jalan' }).click();
  await gh.page.getByRole('dialog').getByRole('button', { name: 'Buat surat jalan' }).click();
  await expect(gh.page).toHaveURL(/\/sales\/deliveries\?id=/, { timeout: 90_000 });
  const dlg = gh.page.getByRole('dialog');
  // M6 (DST-R03): the delivery is picked to STAGING before it may leave.
  await expect(dlg.getByText(/Belum di-pick/)).toBeVisible();
  const doId = new URL(gh.page.url()).searchParams.get('id')!;
  const pl = (await call<{ id: string; lines: { id: string }[] }>(gh.page, 'POST', '/distribution/pick-lists', { warehouseId: wh.id, deliveryIds: [doId] })).body;
  for (const l of pl.lines) expect((await call(gh.page, 'POST', `/distribution/pick-lists/${pl.id}/lines/${l.id}/pick`)).ok).toBe(true);
  await gh.page.reload();
  await expect(dlg.getByText('Siap muat')).toBeVisible({ timeout: 60_000 });
  await dlg.getByRole('button', { name: 'Berangkat' }).click();
  await expect(gh.page.getByText(/berangkat — stok keluar/)).toBeVisible();
  await dlg.getByLabel(`Diterima ${pick!.code}`).fill('1');
  await dlg.getByLabel('Nama penerima').fill('Pak Budi');
  await gh.page.screenshot({ path: info.outputPath('delivery-confirm.png') });
  await dlg.getByRole('button', { name: 'Konfirmasi diterima' }).click();
  await expect(gh.page.getByText(/faktur SI\/.* dibuat/)).toBeVisible();
  await gh.ctx.close();

  // 4) Finance records the payment (oldest invoice first).
  const fs = await as(browser, 'staf.keuangan');
  const ar = (await call<{ data: { outstanding: string }[] }>(fs.page, 'GET', `/sales/ar?customerId=${pick!.customer.id}`)).body.data;
  const due = ar.reduce((s, i) => s + Number(i.outstanding), 0);
  await fs.page.goto('/sales/receivables');
  await fs.page.getByRole('button', { name: '+ Pelunasan' }).click();
  const rf = fs.page.getByRole('dialog');
  await rf.getByRole('combobox', { name: 'Pelanggan' }).click();
  await fs.page.getByRole('option', { name: new RegExp(pick!.customer.code) }).click();
  await rf.getByRole('combobox', { name: 'Masuk ke rekening' }).click();
  await fs.page.getByRole('option', { name: /BCA Operasional/ }).click();
  await rf.getByLabel('Nilai').fill(due.toFixed(2));
  await fs.page.screenshot({ path: info.outputPath('receipt.png') });
  await rf.getByRole('button', { name: 'Simpan pelunasan' }).click();
  await expect(fs.page.getByText(/RCV\/.* dicatat/)).toBeVisible();
  await fs.ctx.close();

  // 5) Sales manager's dashboard shows the sales strip.
  await mgr.page.goto('/dashboard');
  await expect(mgr.page.getByRole('heading', { name: 'Penjualan' })).toBeVisible({ timeout: 60_000 });
  await mgr.page.screenshot({ path: info.outputPath('dashboard-sales-mobile.png'), fullPage: true });
  await mgr.ctx.close();
});
