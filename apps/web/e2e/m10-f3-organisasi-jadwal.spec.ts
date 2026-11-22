import { expect, test, type Page } from '@playwright/test';

// M10 F3 (ADR-039): Dasbor HRD (30-day chart, agenda), Organisasi (chart + unit panel), Jadwal shift
// (weekly planner: change a shift → draft → publish), and the compact employee table with the panel.
const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };
const shots = process.env.PROFILE_SHOTS;

async function login(page: Page) {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(admin.username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(admin.password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 90_000 });
}

test('dasbor, organisasi, jadwal shift, tabel ringkas', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 200));
  });
  await login(page);

  // Dashboard
  await page.goto('/hrd');
  await expect(page.getByTestId('hrd-summary')).toContainText('pengajuan');
  await expect(page.getByRole('region', { name: 'Kehadiran 30 hari' }).getByRole('group')).toBeVisible();
  await expect(page.getByTestId('agenda').getByRole('listitem').first()).toBeVisible();
  await expect(page.getByTestId('agenda')).toContainText('Kontrak Dewi Santika habis');
  if (shots) await page.screenshot({ path: `${shots}/m10-f3-dasbor.png`, fullPage: true });

  // Organisation chart → unit panel; list mode
  await page.goto('/hrd/organisasi');
  await expect(page.getByTestId('org-unit')).toHaveCount(9);
  await page.getByTestId('org-unit').filter({ hasText: 'Gudang' }).first().click();
  await expect(page.getByTestId('unit-name')).toHaveText('Gudang');
  await expect(page.getByRole('complementary', { name: 'Detail unit' })).toContainText('Staf Gudang');
  if (shots) await page.screenshot({ path: `${shots}/m10-f3-organisasi.png` });
  await page.getByRole('tab', { name: 'Daftar unit' }).click();
  await expect(page.getByRole('region', { name: 'Daftar unit' })).toContainText('Distribusi');

  // Weekly planner: change one shift → draft badge → publish
  await page.goto('/hrd/jadwal');
  await expect(page.getByTestId('shift-cell').first()).toBeVisible();
  const cells = await page.getByTestId('shift-cell').count();
  expect(cells % 7).toBe(0);
  await page.getByTestId('shift-cell').nth(3).click();
  await page.getByRole('menu', { name: 'Pilih shift' }).getByRole('menuitem', { name: /Middle/ }).click();
  await expect(page.getByTestId('draft-badge')).toContainText('1 perubahan belum terbit');
  await expect(page.getByTestId('shift-cell').nth(3)).toContainText('Middle');
  if (shots) await page.screenshot({ path: `${shots}/m10-f3-jadwal.png`, fullPage: true });
  await page.getByRole('button', { name: 'Terbitkan' }).click();
  await expect(page.getByText('Sudah terbit — karyawan bisa melihat')).toBeVisible();
  await page.getByRole('button', { name: 'Minggu berikutnya' }).click();
  await expect(page.getByTestId('shift-cell').first()).toBeVisible();

  // Employee table drops columns while the panel is open.
  await page.goto('/hrd/karyawan');
  await expect(page.getByRole('columnheader', { name: 'CABANG' })).toBeVisible();
  await page.getByTestId('employee-row').first().click();
  await expect(page.getByRole('columnheader', { name: 'CABANG' })).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  if (shots) await page.screenshot({ path: `${shots}/m10-f3-karyawan-1440.png` });
  expect(errors).toEqual([]);
});
