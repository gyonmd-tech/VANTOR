import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

// Next.js 16 keeps visited routes mounted but hidden: query with getByRole/getByLabel (accessibility tree).
const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };
const demoPassword = process.env.SEED_DEMO_PASSWORD ?? '';

async function login(page: Page, username: string, password: string, home: RegExp = /\/(dashboard|start|inventory|products|purchasing|sales|distribution|store|accounting|analytics|office|admin|hrd|absensi|pos)(\/|\?|$)/) {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page).toHaveURL(home, { timeout: 90_000 });
}

async function call<T>(page: Page, method: 'GET' | 'POST', url: string, data?: object): Promise<{ ok: boolean; status: number; body: T }> {
  const csrf = (await page.context().cookies()).find((c) => c.name === 'csrf')?.value ?? '';
  const res = await page.request.fetch(`/api/v1${url}`, { method, headers: { 'x-csrf-token': csrf }, data });
  return { ok: res.ok(), status: res.status(), body: (await res.json()) as T };
}

async function as(browser: Browser, username: string, opts: { mobile?: boolean; home?: RegExp } = {}): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext(opts.mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'id-ID' } : { viewport: { width: 1280, height: 800 }, locale: 'id-ID' });
  const page = await ctx.newPage();
  await login(page, username, username === admin.username ? admin.password : demoPassword, opts.home);
  return { ctx, page };
}

type So = { id: string; version: number; status: string; lines: { id: string; qty: string }[] };

test('Distribusi: Dispatcher pick list → trip → sopir di HP (satu konfirmasi offline) → kasir menutup trip', async ({ browser }, info) => {
  test.skip(!admin.password || !demoPassword, 'SEED_ADMIN_PASSWORD / SEED_DEMO_PASSWORD not set');
  test.setTimeout(600_000); // first compile of the distribution routes in dev

  // ── Data: two confirmed sales orders with a DRAFT delivery each (sales admin + warehouse head, via API). ──
  const sa = await as(browser, 'admin.sales');
  const whs = (await call<{ id: string; code: string }[]>(sa.page, 'GET', '/inventory/warehouses')).body;
  const wh = whs.find((w) => w.code === 'GD-CKR')!;
  const customers = (await call<{ data: { id: string; code: string; name: string; isActive: boolean; customer: { cod: boolean; priceList: { code: string } | null } | null }[] }>(sa.page, 'GET', '/partners?role=customer&pageSize=200')).body.data.filter(
    (c) => c.isActive && c.customer && !c.customer.cod && c.customer.priceList?.code.startsWith('GROSIR'),
  );
  const stock = (await call<{ data: { product: { id: string; code: string }; qtyOnHand: string }[] }>(sa.page, 'GET', `/inventory/stock?warehouseId=${wh.id}&pageSize=200`)).body.data.filter((s) => Number(s.qtyOnHand) > 500);
  test.skip(customers.length < 2 || stock.length === 0, 'Jalankan uv run seed-master / seed-stock / seed-sales dulu');
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const gh = await as(browser, 'kepala.gudang');
  const drops: { customer: string; doId: string; docNo: string }[] = [];
  for (const c of customers) {
    if (drops.length === 2) break;
    for (const s of stock.slice(0, 25)) {
      const prod = (await call<{ uoms: { uomCode: string; factorToBase: string }[]; baseUom: string }>(sa.page, 'GET', `/products/${s.product.id}`)).body;
      const uom = [...prod.uoms].sort((a, b) => Number(b.factorToBase) - Number(a.factorToBase))[0]?.uomCode ?? prod.baseUom;
      const body = { customerId: c.id, warehouseId: wh.id, orderDate: today, lines: [{ productId: s.product.id, uomCode: uom, qty: '2', discPct: '0' }] };
      const pv = await call<{ approvalReasons: unknown[] }>(sa.page, 'POST', '/sales/orders/preview', body);
      if (!pv.ok || pv.body.approvalReasons.length > 0) continue; // needs a price and no approval
      const so = (await call<So>(sa.page, 'POST', '/sales/orders', body)).body;
      const sub = await call<So>(sa.page, 'POST', `/sales/orders/${so.id}/submit`, { version: so.version });
      if (!sub.ok || sub.body.status !== 'CONFIRMED') continue;
      const d = await call<{ id: string; docNo: string }>(gh.page, 'POST', '/sales/deliveries', { orderId: so.id, deliveryDate: today, lines: sub.body.lines.map((l) => ({ orderLineId: l.id, qty: l.qty })) });
      expect(d.ok).toBe(true);
      drops.push({ customer: c.name, doId: d.body.id, docNo: d.body.docNo });
      break;
    }
  }
  test.skip(drops.length < 2, 'Tidak ada pelanggan grosir non-COD dengan harga & stok');
  await sa.ctx.close();
  await gh.ctx.close();

  // ── 1) Dispatcher: pick list for both deliveries, every line "Diambil". ──
  const dsp = await as(browser, 'dispatcher');
  await dsp.page.goto('/distribution/pick-lists');
  await dsp.page.getByRole('button', { name: '+ Buat pick list' }).click();
  const pf = dsp.page.getByRole('dialog');
  await pf.getByRole('combobox', { name: 'Gudang' }).click();
  await dsp.page.getByRole('option', { name: /GD-CKR/ }).click();
  for (const d of drops) await pf.getByRole('checkbox', { name: new RegExp(d.docNo.replaceAll('/', '\\/')) }).check();
  await pf.getByRole('button', { name: 'Buat pick list (2)' }).click();
  await expect(dsp.page).toHaveURL(/\/distribution\/pick-lists\?id=/, { timeout: 90_000 });
  const lines = dsp.page.getByRole('list', { name: 'Baris pick list' }).getByRole('listitem');
  await expect(lines.first()).toBeVisible();
  const n = await lines.count();
  for (let i = 1; i <= n; i++) await dsp.page.getByRole('button', { name: `Diambil baris ${i}`, exact: true }).click();
  await expect(dsp.page.getByText(/surat jalan siap muat/)).toBeVisible({ timeout: 60_000 });
  await dsp.page.screenshot({ path: info.outputPath('pick-list.png'), fullPage: true });

  // ── 2) Dispatcher: trip with both drops for the driver who has a login (sopir.1 = Asep Saepudin). ──
  await dsp.page.goto('/distribution/trips');
  await dsp.page.getByRole('button', { name: '+ Buat trip' }).click();
  const tf = dsp.page.getByRole('dialog');
  await tf.getByRole('combobox', { name: 'Gudang asal' }).click();
  await dsp.page.getByRole('option', { name: /GD-CKR/ }).click();
  await tf.getByRole('combobox', { name: 'Armada' }).click();
  await dsp.page.getByRole('option', { name: /TRK-01/ }).click();
  await tf.getByRole('combobox', { name: 'Sopir' }).click();
  await dsp.page.getByRole('option', { name: /Asep Saepudin/ }).click();
  await tf.getByLabel('Uang jalan (Rp)').fill('200000');
  await tf.getByRole('combobox', { name: 'Rekening kas kantor' }).click();
  await dsp.page.getByRole('option', { name: /KAS-HO/ }).click();
  for (const d of drops) await tf.getByRole('checkbox', { name: new RegExp(d.docNo.replaceAll('/', '\\/')) }).check();
  await expect(tf.getByRole('list', { name: 'Urutan drop' }).getByRole('listitem')).toHaveCount(2);
  await dsp.page.screenshot({ path: info.outputPath('trip-form.png') });
  await tf.getByRole('button', { name: 'Buat trip', exact: true }).click();
  await expect(dsp.page).toHaveURL(/\/distribution\/trips\?id=/, { timeout: 90_000 });
  await expect(dsp.page.getByText('Direncanakan').first()).toBeVisible();
  const tripId = new URL(dsp.page.url()).searchParams.get('id')!;
  const tripNo = (await call<{ docNo: string }>(dsp.page, 'GET', `/distribution/trips/${tripId}`)).body.docNo;

  // ── 3) Driver on the phone: lands on /driver, departs, confirms one drop online and one offline. ──
  const drv = await as(browser, 'sopir.1', { mobile: true, home: /\/driver/ });
  const nav = drv.page.getByRole('navigation', { name: 'Trip saya' });
  // The trip list (several open trips) or this trip alone — wait for whichever renders, then pick ours.
  await expect(nav.or(drv.page.getByRole('heading', { name: tripNo })).first()).toBeVisible({ timeout: 90_000 });
  if (await nav.isVisible().catch(() => false)) await nav.getByRole('button', { name: new RegExp(tripNo.split('/').pop()!) }).click();
  await expect(drv.page.getByRole('heading', { name: tripNo })).toBeVisible({ timeout: 90_000 });
  await drv.page.getByRole('button', { name: 'Berangkat', exact: true }).click();
  await drv.page.getByRole('dialog').getByRole('button', { name: 'Berangkat sekarang' }).click();
  await expect(drv.page.getByText(/trip berangkat/)).toBeVisible({ timeout: 90_000 });

  const stop = (seq: number) => drv.page.getByRole('listitem', { name: new RegExp(`^Drop ${seq} `) });
  await stop(1).getByRole('button', { name: /^Konfirmasi / }).click();
  const sheet = drv.page.getByRole('dialog');
  await sheet.getByLabel('Nama penerima').fill('Pak Budi');
  const pad = sheet.getByRole('img', { name: 'Tanda tangan penerima' });
  const box = (await pad.boundingBox())!;
  await drv.page.mouse.move(box.x + 30, box.y + 40);
  await drv.page.mouse.down();
  await drv.page.mouse.move(box.x + 120, box.y + 90, { steps: 6 });
  await drv.page.mouse.move(box.x + 200, box.y + 50, { steps: 6 });
  await drv.page.mouse.up();
  await drv.page.screenshot({ path: info.outputPath('driver-confirm-mobile.png'), fullPage: true });
  await sheet.getByRole('button', { name: 'Konfirmasi diterima' }).click();
  await expect(stop(1).getByText('Selesai')).toBeVisible({ timeout: 90_000 });
  await expect(stop(1).getByText(/Faktur SI\//)).toBeVisible();

  // No signal: the confirmation waits in the phone's queue (ADR-023) and is sent when the signal is back.
  await drv.ctx.setOffline(true);
  await stop(2).getByRole('button', { name: /^Konfirmasi / }).click();
  await sheet.getByLabel('Nama penerima').fill('Bu Sari');
  await sheet.getByRole('button', { name: 'Konfirmasi diterima' }).click();
  await expect(drv.page.getByText('1 aksi menunggu sinyal')).toBeVisible({ timeout: 30_000 });
  await expect(stop(2).getByText('Menunggu sinyal')).toBeVisible();
  await drv.page.screenshot({ path: info.outputPath('driver-offline-queue.png'), fullPage: true });
  await drv.ctx.setOffline(false);
  await expect(stop(2).getByText('Selesai')).toBeVisible({ timeout: 90_000 });
  await expect(drv.page.getByText(/aksi menunggu sinyal/)).toHaveCount(0);

  await drv.page.getByRole('button', { name: '+ Biaya' }).click();
  await sheet.getByLabel('Nominal (Rp)').fill('50000');
  await sheet.getByRole('button', { name: 'Simpan biaya' }).click();
  await expect(drv.page.getByText('1 biaya dicatat.')).toBeVisible({ timeout: 60_000 });
  await drv.page.getByRole('button', { name: 'Sudah pulang' }).click();
  await drv.page.getByRole('dialog').getByRole('button', { name: 'Ya, sudah pulang' }).click();
  await expect(drv.page.getByText(/Trip pulang/)).toBeVisible({ timeout: 90_000 });
  await drv.page.screenshot({ path: info.outputPath('driver-returned-mobile.png'), fullPage: true });
  await drv.ctx.close();

  // ── 4) Finance closes the trip: the deposit equals advance − expense. ──
  const fs = await as(browser, 'staf.keuangan');
  await fs.page.goto(`/distribution/trips?id=${tripId}`);
  await expect(fs.page.getByText('Sudah pulang').first()).toBeVisible({ timeout: 90_000 });
  await fs.page.getByRole('button', { name: 'Tutup trip' }).click();
  const st = fs.page.getByRole('dialog');
  await expect(st.getByLabel('Setor aktual (Rp)')).toHaveValue('150000');
  await fs.page.screenshot({ path: info.outputPath('settle.png') });
  await st.getByRole('button', { name: 'Tutup trip' }).click();
  await expect(fs.page.getByText(/Trip ditutup/)).toBeVisible({ timeout: 90_000 });
  await expect(fs.page.getByText('Selesai (ditutup)').first()).toBeVisible();
  await fs.ctx.close();

  // ── 5) The dispatcher's dashboard shows the distribution strip. ──
  await dsp.page.goto('/dashboard');
  await expect(dsp.page.getByRole('heading', { name: 'Distribusi' })).toBeVisible({ timeout: 60_000 });
  await dsp.page.screenshot({ path: info.outputPath('dashboard-distribution.png'), fullPage: true });
  await dsp.ctx.close();
});
