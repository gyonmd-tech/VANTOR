import { expect, test } from '@playwright/test';

const admin = {
  username: process.env.SEED_ADMIN_USERNAME ?? 'admin',
  password: process.env.SEED_ADMIN_PASSWORD ?? '',
};

test('login → tambah produk → muncul di daftar → ubah harga', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  const code = `E2E-${Date.now().toString(36).toUpperCase()}`;

  // Protected pages redirect to login.
  await page.goto('/products');
  await expect(page).toHaveURL(/\/login/);

  await page.getByLabel('Username').fill(admin.username);
  await page.getByLabel('Password').fill(admin.password);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page).toHaveURL(/\/products/);
  await expect(page.getByTestId('current-user')).toHaveText('Administrator');

  await page.getByRole('button', { name: '+ Tambah produk' }).click();
  await page.getByLabel('Kode produk').fill(code);
  await page.getByLabel('Nama produk').fill('Produk Uji E2E');
  await page.getByLabel('Kategori').fill('Uji');
  await page.getByLabel('Harga retail (Rp)').fill('12500');
  await page.getByRole('button', { name: 'Simpan produk' }).click();

  await expect(page).toHaveURL(/\/products$/);
  await page.getByLabel('Cari produk').fill(code);
  const row = page.getByRole('row', { name: new RegExp(code) });
  await expect(row).toContainText('Rp 12.500');

  await row.getByRole('link', { name: code }).click();
  await page.getByLabel('Harga retail (Rp)').fill('13000');
  await page.getByRole('button', { name: 'Simpan perubahan' }).click();
  await page.getByLabel('Cari produk').fill(code);
  await expect(page.getByRole('row', { name: new RegExp(code) })).toContainText('Rp 13.000');
});

test('validasi form tampil per field', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  await page.goto('/login');
  await page.getByLabel('Username').fill(admin.username);
  await page.getByLabel('Password').fill(admin.password);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await page.goto('/products/new');
  await page.getByRole('button', { name: 'Simpan produk' }).click();
  await expect(page.getByText('Minimal 2 karakter').first()).toBeVisible();
});
