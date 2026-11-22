import { expect, test, type Page } from '@playwright/test';

// M10 F7 (ADR-039): Absensi on a phone — clock in/out, the three special cases (outside the area,
// face not clear, no signal), my schedule, and history with a forgotten-clock-out correction.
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

async function simulate(page: Page, group: string, option: string) {
  const sim = page.getByTestId('simulator');
  if (!(await sim.evaluate((el) => (el as HTMLDetailsElement).open))) await sim.locator('summary').click();
  await sim.getByRole('radiogroup', { name: `Simulasi ${group}` }).getByRole('radio', { name: option }).click();
}
async function resetToday(page: Page) {
  const sim = page.getByTestId('simulator');
  if (!(await sim.evaluate((el) => (el as HTMLDetailsElement).open))) await sim.locator('summary').click();
  await sim.getByRole('button', { name: 'Ulang absen hari ini' }).click();
  await expect(page.getByTestId('tap-button').filter({ visible: true })).toContainText('Masuk kerja');
}

test('absen dari HP: masuk, di luar lokasi, wajah kurang jelas, tanpa sinyal', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 200));
  });
  await login(page);
  await page.goto('/absensi');
  await expect(page.getByTestId('clock')).not.toHaveText('--.--');
  await resetToday(page);
  if (shots) await page.screenshot({ path: `${shots}/m10-f7-absen.png`, fullPage: true });

  // Normal clock-in.
  await page.getByTestId('tap-button').filter({ visible: true }).click();
  await expect(page.getByTestId('tap-button').filter({ visible: true })).toContainText('Pulang kerja');
  await expect(page.getByTestId('headline')).toContainText('Kamu masuk');

  // Outside the store: explain and clock in anyway.
  await resetToday(page);
  await simulate(page, 'lokasi', '340 m jauh');
  await page.getByTestId('tap-button').filter({ visible: true }).click();
  await expect(page.getByRole('heading', { name: /Kamu masih \d+ m dari Toko Bekasi/ })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/m10-f7-luar.png`, fullPage: true });
  await page.getByRole('button', { name: /Absen di luar lokasi/ }).first().click();
  await page.getByRole('button', { name: 'Tugas kirim' }).click();
  await page.getByRole('button', { name: 'Absen di luar lokasi', exact: true }).click();
  await expect(page.getByTestId('tap-button').filter({ visible: true })).toContainText('Pulang kerja');

  // Face not clear: two retries, the third goes through (checked by the supervisor).
  await resetToday(page);
  await simulate(page, 'lokasi', 'Di toko');
  await simulate(page, 'wajah', 'Kurang jelas');
  await page.getByTestId('tap-button').filter({ visible: true }).click();
  await expect(page.getByTestId('face-frame')).toContainText('Percobaan 1 dari 3');
  if (shots) await page.screenshot({ path: `${shots}/m10-f7-wajah.png`, fullPage: true });
  await page.getByRole('button', { name: 'Foto ulang' }).click();
  await expect(page.getByTestId('face-frame')).toContainText('Percobaan 2 dari 3');
  await page.getByRole('button', { name: 'Foto ulang' }).click();
  await expect(page.getByTestId('tap-button').filter({ visible: true })).toContainText('Pulang kerja');

  // No signal: saved on the phone, sent later.
  await resetToday(page);
  await simulate(page, 'wajah', 'Cocok');
  await simulate(page, 'sinyal', 'Tidak ada');
  await page.getByTestId('tap-button').filter({ visible: true }).click();
  await expect(page.getByTestId('offline-card')).toContainText('Absen kamu sudah tercatat');
  if (shots) await page.screenshot({ path: `${shots}/m10-f7-offline.png`, fullPage: true });
  await page.getByRole('button', { name: /Coba kirim sekarang/ }).click();
  await expect(page.getByTestId('tap-button').filter({ visible: true })).toContainText('Pulang kerja');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

test('jadwal saya & riwayat absen dengan koreksi lupa pulang', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page.goto('/absensi/jadwal');
  await expect(page.getByTestId('day-tab')).toHaveCount(7);
  await expect(page.getByTestId('week-hours')).toContainText(/\d+ jam · \d+ shift/);
  await page.getByTestId('day-tab').nth(2).click();
  await expect(page.getByTestId('day-card')).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/m10-f7-jadwal.png`, fullPage: true });

  await page.goto('/absensi/riwayat');
  await expect(page.getByTestId('history-row').first()).toBeVisible();
  // Dewi's forgotten clock-out is 3–9 days back: this month, or last month early in a month.
  if (!(await page.getByRole('button', { name: 'Bereskan' }).count())) {
    await page.getByRole('button', { name: 'Bulan sebelumnya' }).click();
    await expect(page.getByTestId('history-row').first()).toBeVisible();
  }
  await page.getByRole('button', { name: 'Bereskan' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Ajukan koreksi' });
  await sheet.getByRole('button', { name: 'Tambah 5 menit' }).click();
  await sheet.getByRole('radio', { name: 'HP mati' }).click();
  if (shots) await page.screenshot({ path: `${shots}/m10-f7-koreksi.png`, fullPage: true });
  await sheet.getByRole('button', { name: /^Kirim ke/ }).click();
  await expect(page.getByRole('status')).toContainText('terkirim');
  await expect(page.getByTestId('day-list')).toContainText('Koreksi dikirim');
});
