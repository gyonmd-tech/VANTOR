import { expect, test, type Page } from '@playwright/test';

// Next.js 16 keeps visited routes mounted but hidden: query with getByRole/getByLabel (accessibility tree).
const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };

async function login(page: Page) {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(admin.username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(admin.password);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page).toHaveURL(/\/(dashboard|start|inventory|products|purchasing|sales|distribution|store|accounting|analytics|office|admin|hrd|absensi|pos)(\/|\?|$)/);
}

/** API call with the browser's session cookie and CSRF token (test data setup only). */
async function call<T>(page: Page, method: 'GET' | 'POST', url: string, opts: { data?: object; multipart?: Record<string, unknown> } = {}): Promise<T> {
  const csrf = (await page.context().cookies()).find((c) => c.name === 'csrf')?.value ?? '';
  const res = await page.request.fetch(`/api/v1${url}`, { method, headers: { 'x-csrf-token': csrf }, data: opts.data, multipart: opts.multipart as never });
  expect(res.ok(), `${method} ${url}: ${res.status()} ${await res.text()}`).toBeTruthy();
  return (await res.json()) as T;
}

test('Inventory: stok awal → kirim transfer → terima dengan selisih → kartu stok → opname', async ({ page }, info) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  const run = Date.now().toString(36).toUpperCase();
  const code = `E2E-INV-${run}`;
  const rack = `E2E-${run}`.slice(0, 16);

  await login(page);

  // ── Setup: a product, a dedicated DC rack, opening stock 50 via the Data Hub ──────────────
  const cats = await call<{ id: string; code: string }[]>(page, 'GET', '/catalog/categories');
  const product = await call<{ id: string }>(page, 'POST', '/products', {
    data: { code, name: `Sabun E2E ${run}`, categoryId: cats.find((c) => c.code === 'UMUM')!.id, baseUom: 'PCS' },
  });
  const whs = await call<{ id: string; code: string }[]>(page, 'GET', '/inventory/warehouses');
  const dc = whs.find((w) => w.code === 'GD-CKR')!;
  await call(page, 'POST', `/warehouses/${dc.id}/locations`, { data: { code: rack, name: 'Rak E2E', type: 'STORAGE' } });
  const csv = `﻿gudang;rak;kode_produk;satuan;qty;batch;ed;harga_pokok\r\nGD-CKR;${rack};${code};PCS;50;;;1000`;
  const prev = await call<{ jobId: string; summary: { create: number } }>(page, 'POST', '/data-hub/imports', {
    multipart: { entity: 'stocks', file: { name: 'stok.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') } },
  });
  expect(prev.summary.create).toBe(1);
  await call(page, 'POST', `/data-hub/imports/${prev.jobId}/commit`);

  // ── Stock list ───────────────────────────────────────────────────────────────────────────
  await page.goto('/inventory');
  await page.getByRole('textbox', { name: 'Cari produk' }).fill(code);
  await expect(page.getByRole('row', { name: new RegExp(code) })).toContainText('50');

  // ── Transfer: DC pushes 5 to the Bekasi store, ships (FEFO), store receives 4 ────────────
  await page.goto('/inventory/transfers');
  await page.getByRole('button', { name: '+ Kirim stok' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Dari gudang' }).click();
  await dialog.getByRole('option', { name: /^GD-CKR/ }).click();
  await dialog.getByRole('combobox', { name: 'Ke gudang' }).click();
  await dialog.getByRole('option', { name: /^GD-BKS/ }).click();
  await dialog.getByLabel('Tambah barang').fill(code);
  await dialog.getByRole('button', { name: new RegExp(code) }).click();
  await dialog.getByLabel(`Qty ${code}`).fill('5');
  await dialog.getByRole('button', { name: 'Buat transfer' }).click();
  // First visit of a dynamic route compiles it in the dev server (can exceed 30 s when cold).
  await expect(page).toHaveURL(/\/inventory\/transfers\/[0-9a-f-]{36}/, { timeout: 90_000 });

  await page.getByRole('button', { name: 'Kirim (ambil stok FEFO)' }).click();
  await expect(page.getByText('Barang dikirim')).toBeVisible();

  // The receive screen is used on a phone at the store.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel(`Qty diterima ${code}`).fill('4');
  await page.getByLabel('Catatan selisih (wajib)').fill('1 pcs pecah');
  await page.screenshot({ path: info.outputPath('transfer-receive-mobile.png'), fullPage: true });
  await page.getByRole('button', { name: 'Terima barang' }).click();
  await expect(page.getByText('Diterima dengan selisih').first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'penyesuaian stok' })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });

  // ── Stock card shows the ledger with a running balance ───────────────────────────────────
  await page.goto(`/inventory/stock-card?productId=${product.id}&warehouseId=${dc.id}`);
  await expect(page.getByRole('cell', { name: 'Stok awal' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Transfer keluar' })).toBeVisible();
  await expect(page.getByText(/Saldo akhir\s*45/)).toBeVisible();

  // ── Count the dedicated rack: matches the system → posted at once, rack unlocked ─────────
  await page.goto('/inventory/counts');
  await page.getByRole('button', { name: '+ Mulai opname' }).click();
  const countDialog = page.getByRole('dialog');
  await countDialog.getByRole('combobox', { name: 'Gudang' }).click();
  await countDialog.getByRole('option', { name: /^GD-CKR/ }).click();
  await countDialog.getByRole('checkbox', { name: rack }).check();
  await countDialog.getByRole('button', { name: 'Kunci rak & mulai hitung' }).click();
  await expect(page).toHaveURL(/\/inventory\/counts\/[0-9a-f-]{36}/, { timeout: 90_000 });
  const counted = page.getByLabel(`Hitungan ${code}`);
  await counted.fill('45');
  await counted.press('Enter');
  await expect(page.getByText('Disimpan.')).toBeVisible();
  await page.getByRole('button', { name: 'Ajukan hasil opname' }).click();
  await expect(page.getByText('Opname diajukan.')).toBeVisible();
  await expect(page.getByText(/saldo sistem sudah sama dengan hasil hitung/)).toBeVisible();
  await page.screenshot({ path: info.outputPath('count-posted.png'), fullPage: true });

  // ── Exceptions page renders ──────────────────────────────────────────────────────────────
  await page.goto('/inventory/exceptions');
  await expect(page.getByRole('heading', { name: 'Pengecualian & kedaluwarsa' })).toBeVisible();

  // ── Role dashboard (design system v1): warehouse view with flow and open work ────────────
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Alur transfer' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Transfer terbuka' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Nilai persediaan/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath('dashboard-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: info.outputPath('dashboard-mobile.png'), fullPage: true });
  await page.getByRole('button', { name: 'Buka menu' }).click();
  await page.screenshot({ path: info.outputPath('drawer-mobile.png') });
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 800 });

  // ── Design system revisi 1: dropdown, date range, multi-level sidebar ────────────────────
  await page.goto(`/inventory/stock-card?productId=${product.id}`);
  await page.getByRole('combobox', { name: 'Gudang' }).click();
  await expect(page.getByRole('option', { name: /^GD-CKR/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath('dropdown-open.png') });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Rentang tanggal' }).click();
  await page.getByRole('button', { name: '7 hari terakhir' }).click();
  await page.screenshot({ path: info.outputPath('daterange-open.png') });
  await page.getByRole('button', { name: 'Terapkan' }).click();
  await expect(page).toHaveURL(/from=\d{4}-\d{2}-\d{2}&to=/);
  await expect(page.getByRole('group', { name: 'Inventory' }).getByRole('link', { name: 'Kartu stok' })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Ciutkan sidebar' }).click();
  await page.getByRole('link', { name: 'Inventory' }).hover();
  await page.screenshot({ path: info.outputPath('sidebar-rail.png') });
  await page.getByRole('button', { name: 'Lebarkan sidebar' }).click();
});
