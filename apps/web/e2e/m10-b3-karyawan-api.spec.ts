import { expect, test, type Page } from '@playwright/test';

// M10 B3 (ADR-040): HRD › Karyawan on the API — the list comes from the server (not the 128 sample
// rows), the viewer's HR role comes from the session, a masked NIK opens only with a reason and the
// opening shows up in Log akses.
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

test('karyawan dari server: peran dari sesi, NIK dibuka dengan alasan, tercatat di log akses', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(240_000);
  await page.addInitScript(() => window.localStorage.setItem('vantor.hr.data', 'api'));
  await page.setViewportSize({ width: 1600, height: 960 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);

  await page.goto('/hrd/karyawan');
  const listCall = await page.waitForResponse((r) => r.url().includes('/api/v1/hr/employees') && r.request().method() === 'GET', { timeout: 90_000 });
  const rows = (await (await page.request.get(listCall.url())).json()) as unknown[];
  expect(rows.length).toBeGreaterThanOrEqual(49);
  await expect(page.getByText(new RegExp(`^${rows.length} karyawan · menampilkan`))).toBeVisible();
  await expect(page.getByTestId('hr-preview-banner')).toHaveCount(0);
  await expect(page.getByTestId('hr-viewer-role')).toHaveText('Dilihat sebagai Administrator');

  await page.getByLabel('Cari karyawan').fill('Dewi Santika');
  await expect(page.getByTestId('employee-row')).toHaveCount(1);
  await page.getByTestId('employee-row').click();
  const panel = page.getByRole('complementary', { name: 'Data karyawan' });
  await expect(panel.getByTestId('panel-name')).toHaveText('Dewi Santika');
  await expect(panel).toContainText(/3275 •••• •••• \d{4}/);
  await expect(panel).not.toContainText(/3275\d{12}/);

  const reason = `cek BPJS e2e ${Date.now()}`;
  await panel.getByRole('button', { name: 'Buka' }).first().click();
  await panel.getByLabel('Alasan membuka').fill(reason);
  const revealCall = page.waitForResponse((r) => r.url().includes('/reveal'));
  // The NIK row's submit sits right after its "Buka" (Admin may open the bank account too).
  await panel.getByRole('button', { name: 'Buka' }).nth(1).click();
  expect((await revealCall).status()).toBe(201);
  await expect(panel).toContainText(/3275\d{12}/);
  if (shots) await page.screenshot({ path: `${shots}/m10-b3-karyawan-api.png` });

  await page.goto('/hrd/log-akses');
  await expect(page.getByText(reason).first()).toBeVisible({ timeout: 30_000 });
  expect(errors).toEqual([]);
});
