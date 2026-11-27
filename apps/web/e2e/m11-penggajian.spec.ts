import { expect, test, type Page } from '@playwright/test';

// M11 C5: HRD › Penggajian pages on the API — dashboard, salary profiles, structure & tariffs, and a
// cycle's payslip panel when a cycle exists (the calculation itself is covered by m11-payroll.int.ts).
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

test('penggajian: dasbor, profil gaji, struktur & tarif, rincian slip', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 960 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);

  const runs = page.waitForResponse((r) => r.url().includes('/api/v1/payroll/runs') && r.status() === 200, { timeout: 90_000 });
  await page.goto('/hrd/penggajian');
  await runs;
  await expect(page.getByRole('heading', { name: 'Dasbor penggajian' }).filter({ visible: true })).toBeVisible();
  await expect(page.getByTestId('payroll-hero').filter({ visible: true })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/m11-penggajian.png`, fullPage: true });

  // Start dialog: an unlocked month is refused with a clear reason.
  await page.getByTestId('start-run').filter({ visible: true }).click();
  await page.getByTestId('run-month').fill('2099-01');
  await page.getByTestId('run-create').click();
  await expect(page.getByRole('alert').filter({ hasText: 'belum ditutup HRD' })).toBeVisible();
  await page.getByRole('button', { name: 'Batal' }).click();

  // A cycle's table and payslip panel (when the demo data has one).
  const first = page.getByTestId('run-table').filter({ visible: true }).getByRole('link').first();
  if (await first.count()) {
    await first.click();
    await expect(page.getByTestId('run-title').filter({ visible: true })).toBeVisible();
    const line = page.getByTestId('pay-line').filter({ visible: true }).first();
    if (await line.count()) {
      await line.click();
      await expect(page.getByTestId('line-panel').filter({ visible: true })).toContainText('Gaji bersih');
    }
    if (shots) await page.screenshot({ path: `${shots}/m11-siklus.png`, fullPage: true });
  }

  const profiles = page.waitForResponse((r) => r.url().includes('/api/v1/payroll/profiles') && r.status() === 200, { timeout: 90_000 });
  await page.goto('/hrd/penggajian/profil');
  await profiles;
  const row = page.getByTestId('profile-row').filter({ visible: true }).first();
  await expect(row).toBeVisible();
  await row.click();
  await expect(page.getByTestId('profile-panel').filter({ visible: true })).toContainText('Riwayat');

  await page.goto('/hrd/penggajian/struktur');
  await expect(page.getByTestId('grade-card').filter({ visible: true }).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Tarif BPJS & PPh 21' }).filter({ visible: true }).click();
  await expect(page.getByTestId('tariff-bpjs').filter({ visible: true })).toContainText('BPJS Kesehatan');
  await page.getByRole('tab', { name: 'Aturan hitung' }).filter({ visible: true }).click();
  await expect(page.getByTestId('payroll-rules').filter({ visible: true })).toContainText('Pembagi potongan alpa');

  expect(errors).toEqual([]);
});
