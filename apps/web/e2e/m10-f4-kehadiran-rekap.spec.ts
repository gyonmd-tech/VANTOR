import { expect, test, type Page } from '@playwright/test';

// M10 F4 (ADR-039): today's attendance board (status, arrivals, timeline per person, live feed,
// devices) and the monthly recap: fix the blockers one by one, supervisors check, lock the period.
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

test('papan kehadiran hari ini', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 960 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 200));
  });
  await login(page);
  await page.goto('/hrd/kehadiran');
  await expect(page.getByTestId('kpi-status')).toContainText('sudah masuk');
  await expect(page.getByTestId('board-row').first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Arus kedatangan' }).getByRole('img')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Mesin absensi' })).toContainText('TK-CBT-01');
  if (shots) await page.screenshot({ path: `${shots}/m10-f4-kehadiran.png`, fullPage: true });

  // Rudi has not tapped in today (sample story); filtering shows him.
  await page.getByRole('tab', { name: /Belum absen/ }).click();
  await page.getByLabel('Cari karyawan').fill('Rudi Gunawan');
  // Depends on the clock: before the shift starts, during it, or after it ends (then Alpa).
  const rudi = page.getByTestId('board-row').filter({ hasText: 'Rudi Gunawan' });
  if (await rudi.count()) await expect(rudi.first()).toContainText(/Belum absen|Belum mulai|Alpa/);
  await page.getByLabel('Cari karyawan').fill('');

  // Yesterday: no live badge, back to today.
  await page.getByRole('button', { name: 'Hari sebelumnya' }).click();
  await expect(page.getByRole('button', { name: 'Kembali ke hari ini' })).toBeVisible();
  await page.getByRole('button', { name: 'Kembali ke hari ini' }).click();
  await expect(page.getByText(/^Langsung · /)).toBeVisible();
  expect(errors).toEqual([]);
});

test('rekap bulan lalu: bereskan masalah, atasan mengecek, kunci periode', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1600, height: 960 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  await page.goto('/hrd/rekap');
  await expect(page.getByTestId('recap-row').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('close-period')).toBeDisabled();
  if (shots) await page.screenshot({ path: `${shots}/m10-f4-rekap.png`, fullPage: true });

  const side = page.getByRole('region', { name: 'Selesaikan sebelum dikunci' });
  // Forgotten clock-outs: fill each one.
  for (let i = 0; i < 20 && (await side.getByRole('button', { name: 'Isi jam' }).count()); i++) {
    await side.getByRole('button', { name: 'Isi jam' }).first().click();
    await side.getByRole('button', { name: 'Simpan' }).click();
    await expect(side.getByLabel('Jam pulang')).toHaveCount(0);
  }
  // Machine IDs: take the suggestions, ignore the test account.
  for (let i = 0; i < 5 && (await side.getByRole('button', { name: /Pakai saran|Abaikan/ }).count()); i++) {
    await side.getByRole('button', { name: /Pakai saran|Abaikan/ }).first().click();
    await page.waitForTimeout(300);
  }
  if (await side.getByRole('button', { name: 'Konfirmasi semua alpa' }).count()) await side.getByRole('button', { name: 'Konfirmasi semua alpa' }).click();
  await expect(page.getByTestId('blocker-count')).toHaveText('beres');

  // Supervisors check, then the period can be locked.
  const leads = page.getByRole('region', { name: 'Dicek atasan' }).getByRole('checkbox');
  const n = await leads.count();
  // The checkbox follows the saved state, so wait for each tick to land before the next one.
  for (let i = 0; i < n; i++) {
    if (await leads.nth(i).isChecked()) continue;
    await leads.nth(i).click();
    await expect(leads.nth(i)).toBeChecked();
  }
  await expect(page.getByTestId('close-period')).toBeEnabled();
  await page.getByTestId('close-period').click();
  await expect(page.getByTestId('period-closed')).toContainText('sudah dikunci');
  await expect(page.getByTestId('close-period')).toHaveText(/Sudah dikunci/);
  expect(errors).toEqual([]);
});
