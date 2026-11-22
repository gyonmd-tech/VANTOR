import { expect, test, type Page } from '@playwright/test';

// M10 F1 (ADR-039): HRD & Absensi appear for an admin as a preview on sample data; the data layer
// feeds the starter HRD dashboard; every planned page has a route.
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

test('HRD & Absensi: ruang kerja pratinjau, dasbor dari data contoh, semua rute ada', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(600_000); // visits every route: first compile of each on the dev server is slow
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  await login(page);

  await page.goto('/hrd');
  await expect(page.getByRole('heading', { name: /^(Selamat (pagi|siang|sore|malam)|Halo)/ })).toBeVisible();
  await expect(page.getByTestId('hr-preview-banner')).toBeVisible();
  await expect(page.getByTestId('kpi-active')).toContainText('128');
  await expect(page.getByTestId('hrd-summary')).toContainText(/orang sudah masuk, \d+ belum absen, dan ada \d+ pengajuan yang menunggu/);
  const sidebar = page.locator('[data-shell-sidebar]');
  await expect(sidebar.getByTestId('workspace-switch')).toContainText('HRD');
  if (shots) await page.screenshot({ path: `${shots}/m10-f1-hrd.png` });

  // Both workspaces are offered in the picker.
  await sidebar.getByTestId('workspace-switch').click();
  const menu = page.getByRole('menu', { name: 'Ruang kerja' });
  await expect(menu.getByRole('menuitem', { name: /HRD/ })).toBeVisible();
  await menu.getByRole('menuitem', { name: /Absensi/ }).click();
  await expect(page).toHaveURL(/\/absensi$/);
  await expect(sidebar.getByTestId('workspace-switch')).toContainText('Absensi');

  // Every page of the plan has a route (placeholders until its task).
  for (const [path, title] of [
    ['/hrd/karyawan', 'Karyawan'],
    ['/hrd/organisasi', 'Organisasi'],
    ['/hrd/jadwal', 'Jadwal shift'],
    ['/hrd/kehadiran', 'Kehadiran'],
    ['/hrd/rekap', /^Rekap \w+ \d{4}$/],
    ['/hrd/cuti', 'Cuti & lembur'],
    ['/hrd/pengaturan', 'Pengaturan HRD'],
    ['/hrd/log-akses', 'Siapa membuka data sensitif'],
    ['/absensi/jadwal', 'Jadwal saya'],
    ['/absensi/riwayat', 'Riwayat absen'],
    ['/absensi/ajukan', 'Ajukan'],
    ['/absensi/saya', 'Data saya'],
    ['/absensi/tim', 'Tim saya'],
  ] as const) {
    await page.goto(path);
    // Absensi pages are phone screens: their title is the screen's name, not a page heading.
    const target = path.startsWith('/absensi/') ? page.getByRole('region', { name: title as string, exact: true }) : page.getByRole('heading', typeof title === 'string' ? { name: title, exact: true } : { name: title });
    await expect(target).toBeVisible();
  }

  // Phone width: the dashboard tiles stack and nothing overflows sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/hrd');
  await expect(page.getByTestId('kpi-active')).toContainText('128');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  if (shots) await page.screenshot({ path: `${shots}/m10-f1-hrd-hp.png`, fullPage: true });

  expect(errors).toEqual([]);
});
