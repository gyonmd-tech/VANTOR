import { expect, test } from '@playwright/test';

// Sign-in (design 10–12): brand logo, remembered account on this device, password-only re-entry.
const demoPassword = process.env.SEED_DEMO_PASSWORD ?? '';
const shots = process.env.PROFILE_SHOTS;

test('login: remember this device, then sign in again with password only', async ({ page }) => {
  test.skip(!demoPassword, 'SEED_DEMO_PASSWORD not set');
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('img', { name: 'Vantor' }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Selamat datang kembali' })).toBeVisible();
  await expect(page.getByText('Server normal')).toBeVisible();

  await page.getByLabel('Username').fill('kepala.gudang');
  await page.getByLabel('Kata sandi', { exact: true }).fill(demoPassword);
  await page.getByLabel('Ingat perangkat ini').check();
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await expect(page).toHaveURL(/\/(dashboard|start|inventory|products|purchasing|sales|distribution|store|accounting|analytics|office|admin|hrd|absensi|pos)(\/|\?|$)/);
  await expect(page.getByRole('img', { name: 'Vantor' }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Keluar', exact: true }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole('heading', { name: 'Halo lagi, Siti' })).toBeVisible();
  if (shots) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${shots}/login-mobile-remembered.png`, fullPage: true });
    await page.setViewportSize({ width: 1280, height: 720 });
  }
  await page.getByLabel('Kata sandi', { exact: true }).fill(demoPassword);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await expect(page).toHaveURL(/\/(dashboard|start|inventory|products|purchasing|sales|distribution|store|accounting|analytics|office|admin|hrd|absensi|pos)(\/|\?|$)/);

  // Switch account → plain form again; forget the saved account
  await page.getByRole('button', { name: 'Keluar', exact: true }).first().click();
  await page.getByRole('button', { name: 'Bukan Siti? Ganti akun' }).click();
  await expect(page.getByRole('heading', { name: 'Selamat datang kembali' })).toBeVisible();
  await page.getByRole('button', { name: 'Hapus Siti Rahma dari perangkat ini' }).click();
  await expect(page.getByRole('region', { name: 'Akun di perangkat ini' })).toHaveCount(0);
});
