import { expect, test, type Page } from '@playwright/test';

// v0.12.4 E2E: Penggajian › Laporan & pajak (ringkasan, biaya gaji, BPJS, PPh 21 masa, 1721-A1), the
// Pemotong pajak tab, the prior-employer section on a salary profile and the labor-cost card on the HRD
// dashboard. The tax and 1721-A1 logic (December settlement, stale guard, issuance, files) is covered by
// m11-tax.int.ts; this checks that the screens load and talk to the API without errors.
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

test('laporan & pajak: ringkasan, biaya, BPJS, PPh 21 masa, 1721-A1, pemotong pajak', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1600, height: 960 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const failed: string[] = [];
  page.on('response', (r) => {
    if (r.url().includes('/api/v1/payroll/') && r.status() >= 500) failed.push(`${r.status()} ${r.url()}`);
  });
  await login(page);

  // 1) Dashboard card links to the reports.
  await page.goto('/hrd');
  await expect(page.getByTestId('labor-cost-card').filter({ visible: true })).toContainText('Biaya tenaga kerja');

  // 2) Reports page, tab by tab.
  await page.goto('/hrd/penggajian/laporan');
  await expect(page.getByRole('heading', { name: 'Laporan penggajian & pajak' })).toBeVisible();
  await expect(page.getByTestId('report-highlights')).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/m11-laporan-ringkasan.png`, fullPage: true });
  await page.getByRole('tab', { name: 'Biaya gaji' }).filter({ visible: true }).click();
  await expect(page.getByTestId('cost-table')).toBeVisible();
  await page.getByRole('tab', { name: 'BPJS' }).filter({ visible: true }).click();
  await expect(page.getByText('Iuran per program')).toBeVisible();
  await page.getByRole('tab', { name: 'PPh 21 masa' }).filter({ visible: true }).click();
  await expect(page.getByTestId('pph21-total')).toBeVisible();
  await expect(page.getByText(/Data pajak (lengkap|belum lengkap)/)).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/m11-laporan-pph21.png`, fullPage: true });
  await page.getByRole('tab', { name: 'Bukti potong 1721-A1' }).filter({ visible: true }).click();
  await expect(page.getByTestId('a1-issued')).toBeVisible();

  // 3) Withholder settings: the tab opens from a link, and saving unchanged values succeeds.
  await page.goto('/hrd/penggajian/struktur?tab=pemotong');
  await expect(page.getByTestId('tax-npwp')).toBeVisible();
  await page.getByTestId('tax-save').click();
  await expect(page.getByRole('status').filter({ hasText: 'Tersimpan.' })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/m11-pemotong-pajak.png`, fullPage: true });

  // 4) Prior employer on a salary profile.
  await page.goto('/hrd/penggajian/profil');
  await page.getByTestId('profile-row').filter({ visible: true }).first().click();
  await expect(page.getByTestId('prior-income')).toContainText('pemberi kerja sebelumnya');

  expect(errors, errors.join('\n')).toEqual([]);
  expect(failed, failed.join('\n')).toEqual([]);
});
