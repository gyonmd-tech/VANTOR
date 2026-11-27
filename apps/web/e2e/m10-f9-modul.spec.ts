import { expect, test, type Page } from '@playwright/test';

// M10 F9 (ADR-037/039): Administrasi › Modul in the preview — dependencies are guarded (Absensi needs
// HRD), switching a module off hides its workspace & menus and its pages say so; data comes back.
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

test('modul: ketergantungan dijaga, mematikan menyembunyikan, menyalakan memulihkan', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  await page.goto('/admin/modules');
  await expect(page.getByRole('heading', { name: 'Modul perusahaan' })).toBeVisible();
  await expect(page.getByTestId('modules-count')).toContainText(/\d+ dari 13 aktif/);
  // The switch is company-wide now (B1): a run that stopped half-way may have left modules off.
  await expect(page.getByRole('group', { name: 'Kantor 3D', exact: true }).getByRole('switch')).toBeEnabled({ timeout: 30_000 });
  if (await page.getByRole('button', { name: 'Nyalakan semua' }).isVisible()) await page.getByRole('button', { name: 'Nyalakan semua' }).click();
  await expect(page.getByTestId('modules-count')).toContainText('13 dari 13 aktif');

  // HRD cannot be switched off while Absensi is on.
  const hrd = page.getByRole('group', { name: 'HRD', exact: true });
  await expect(hrd.getByRole('switch')).toBeDisabled();
  await expect(hrd.getByTestId('module-foot')).toContainText('Dipakai Absensi');
  await expect(hrd.getByTestId('module-foot')).toContainText('Penggajian');
  await hrd.click();
  await expect(page.getByTestId('impact')).toContainText('Tidak bisa dimatikan selama Absensi, Penggajian masih menyala');
  if (shots) await page.screenshot({ path: `${shots}/m10-f9-modul.png` });

  // Absensi and Penggajian off, then HRD off.
  await page.getByRole('group', { name: 'Absensi', exact: true }).getByRole('switch').click();
  await expect(page.getByRole('status')).toContainText('Absensi dimatikan');
  await page.getByRole('group', { name: 'Penggajian', exact: true }).getByRole('switch').click();
  await expect(page.getByRole('status')).toContainText('Penggajian dimatikan');
  await expect(hrd.getByRole('switch')).toBeEnabled();
  await hrd.getByRole('switch').click();
  await expect(page.getByTestId('modules-count')).toContainText('10 dari 13 aktif');
  await expect(page.getByTestId('modules-count')).toContainText(/mati: HRD, Absensi, Penggajian/);

  // Absensi now needs HRD first; one button turns both on.
  const absensi = page.getByRole('group', { name: 'Absensi', exact: true });
  await expect(absensi.getByRole('switch')).toBeDisabled();
  await absensi.click();
  await expect(page.getByTestId('impact')).toContainText('Nyalakan HRD dulu');
  if (shots) await page.screenshot({ path: `${shots}/m10-f9-modul-mati.png` });

  // The menu and pages follow; the switch is stored on the server, so it survives a reload.
  await page.goto('/hrd');
  await expect(page.getByTestId('module-off')).toContainText('Modul HRD sedang dimatikan');
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Karyawan', exact: true })).toHaveCount(0);

  await page.goto('/admin/modules');
  await page.getByRole('group', { name: 'Absensi', exact: true }).click();
  await page.getByRole('button', { name: 'Nyalakan HRD, Absensi sekaligus' }).click();
  await expect(page.getByTestId('modules-count')).toContainText('12 dari 13 aktif');
  await expect(page.getByTestId('impact')).toContainText('Dinyalakan oleh Administrator');
  await page.getByRole('group', { name: 'Penggajian', exact: true }).getByRole('switch').click();
  await expect(page.getByTestId('modules-count')).toContainText('13 dari 13 aktif');
  await page.goto('/hrd');
  await expect(page.getByTestId('kpi-active')).toContainText('128');

  // Phone width: no sideways scrolling.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin/modules');
  await expect(page.getByTestId('module-card').first()).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});
