import { expect, test, type Page } from '@playwright/test';

// Next.js 16 keeps visited routes mounted but hidden (React <Activity>), so query the accessibility
// tree with getByRole: it ignores hidden duplicates, unlike getByLabel/CSS selectors.

async function login(page: Page) {
  // Wait for hydration: clicking before React attaches handlers would do a native form submit.
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(admin.username);
  await page.getByLabel('Password').fill(admin.password);
  await page.getByRole('button', { name: 'Masuk' }).click();
}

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

  await login(page);
  await expect(page).toHaveURL(/\/products/);
  await expect(page.getByTestId('current-user')).toHaveText('Administrator');

  await page.getByRole('button', { name: '+ Tambah produk' }).click();
  await page.getByRole('textbox', { name: 'Kode produk' }).fill(code);
  await page.getByRole('textbox', { name: 'Nama produk' }).fill('Produk Uji E2E');
  await page.getByRole('textbox', { name: 'Kategori' }).fill('Uji');
  await page.getByRole('textbox', { name: 'Harga retail (Rp)' }).fill('12500');
  await page.getByRole('button', { name: 'Simpan produk' }).click();

  await expect(page).toHaveURL(/\/products$/);
  await page.getByRole('textbox', { name: 'Cari produk' }).fill(code);
  const row = page.getByRole('row', { name: new RegExp(code) });
  await expect(row).toContainText('Rp 12.500');

  await row.getByRole('link', { name: code }).click();
  await page.getByRole('textbox', { name: 'Harga retail (Rp)' }).fill('13000');
  await page.getByRole('button', { name: 'Simpan perubahan' }).click();
  await page.getByRole('textbox', { name: 'Cari produk' }).fill(code);
  await expect(page.getByRole('row', { name: new RegExp(code) })).toContainText('Rp 13.000');
});

test('validasi form tampil per field', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  await page.goto('/login');
  await login(page);
  await expect(page).toHaveURL(/\/products/); // session cookie is set before navigating on
  await page.goto('/products/new');
  await page.getByRole('button', { name: 'Simpan produk' }).click();
  await expect(page.getByText('Minimal 2 karakter').first()).toBeVisible();
});
