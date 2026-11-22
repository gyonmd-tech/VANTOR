import { expect, test, type Page } from '@playwright/test';

// Next.js 16 keeps visited routes mounted but hidden: query with getByRole (accessibility tree).
const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };

async function login(page: Page) {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(admin.username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(admin.password);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page).toHaveURL(/\/(dashboard|start|inventory|products|purchasing|sales|distribution|store|accounting|analytics|office|admin|hrd|absensi|pos)(\/|\?|$)/);
}

const csv = (rows: string[][]) => Buffer.from('\uFEFF' + rows.map((r) => r.join(';')).join('\r\n'), 'utf8');
const HEADER = ['kode', 'nama', 'kategori', 'merek', 'satuan_dasar', 'satuan_3', 'faktor_3', 'barcode_dasar'];

test('Data Hub: file dengan error terkunci → diperbaiki → tersimpan → produk muncul', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  const run = Date.now().toString(36).toUpperCase();
  const good = (n: number) => [`HUB-${run}-${n}`, `Gula Pasir ${n}kg`, 'Sembako', 'Padi Mas', 'PCS', 'DUS', '12', ''];

  await login(page);
  await page.goto('/admin/data-hub');
  await page.getByRole('combobox', { name: 'Jenis data' }).click();
  await page.getByRole('option', { name: /^Produk/ }).click();

  // 1) a file with one bad row (unit factor 1) cannot be saved
  await page.getByLabel('File impor').setInputFiles({ name: 'produk.csv', mimeType: 'text/csv', buffer: csv([HEADER, good(1), [...good(2).slice(0, 6), '1', '']]) });
  await page.getByRole('button', { name: 'Unggah & pratinjau' }).click();
  await expect(page.getByText('Ada 1 baris error')).toBeVisible();
  await expect(page.getByRole('cell', { name: /faktor_3/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Simpan \d+ baris/ })).toBeDisabled();

  // 2) the corrected file saves every row in one transaction
  await page.getByLabel('File impor').setInputFiles({ name: 'produk.csv', mimeType: 'text/csv', buffer: csv([HEADER, good(1), good(2)]) });
  await page.getByRole('button', { name: 'Unggah & pratinjau' }).click();
  await page.getByRole('button', { name: 'Simpan 2 baris' }).click();
  await expect(page.getByText('Semua baris tersimpan dalam satu transaksi')).toBeVisible();

  await page.getByRole('tab', { name: 'Riwayat impor' }).click();
  await expect(page.getByRole('cell', { name: 'produk.csv' }).first()).toBeVisible();

  await page.goto('/products');
  await page.getByRole('textbox', { name: 'Cari produk' }).fill(`HUB-${run}`);
  await expect(page.getByRole('row', { name: new RegExp(`HUB-${run}-2`) })).toContainText('Sembako');
});
