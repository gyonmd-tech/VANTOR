import { expect, test, type Page } from '@playwright/test';

// M10 F5 (ADR-039): HRD › Cuti & lembur — HR approves/rejects at its step (reason required), reminds
// supervisors, adjusts a balance with a reason (ledger), records leave on someone's behalf; team
// calendar; overtime tab (requests vs actual from attendance).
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

test('cuti: setujui & tolak di tahap HR, ingatkan atasan, penyesuaian saldo, catat cuti, kalender', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 960 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 200));
  });
  await login(page);
  await page.goto('/hrd/cuti');
  await expect(page.getByTestId('leave-row').first()).toBeVisible();
  const waitingBefore = Number((await page.getByTestId('kpi-waiting').locator('span.tabular').first().textContent()) ?? '0');
  if (shots) await page.screenshot({ path: `${shots}/m10-f5-cuti.png`, fullPage: true });

  // Approve the first request waiting at HR.
  const table = page.getByRole('region', { name: 'Pengajuan cuti' });
  await table.getByRole('button', { name: 'Setujui' }).first().click();
  await expect(page.getByRole('status')).toContainText('disetujui');
  await expect(page.getByTestId('kpi-waiting')).toContainText(String(waitingBefore - 1));

  // Reject the next one: a reason is required.
  await table.getByRole('button', { name: 'Tolak', exact: true }).first().click();
  await expect(table.getByRole('button', { name: 'Tolak & kabari' })).toBeDisabled();
  await table.getByLabel('Alasan menolak').fill('Toko kurang orang tanggal itu, bisa geser?');
  await table.getByRole('button', { name: 'Tolak & kabari' }).click();
  await expect(page.getByRole('status')).toContainText('ditolak');
  await page.getByRole('tab', { name: /^Ditolak/ }).click();
  await expect(table.getByTestId('leave-row').first()).toBeVisible();
  await page.getByRole('tab', { name: /^Menunggu/ }).click();

  // A request at the supervisor step: remind.
  await table.getByRole('button', { name: 'Ingatkan' }).first().click();
  await expect(page.getByRole('status')).toContainText('diingatkan');

  // Dewi's ledger: 9 days; adjust +1 with a reason → 10.
  await table.getByTestId('leave-row').filter({ hasText: 'Dewi Santika' }).first().click();
  const ledger = page.getByRole('complementary', { name: 'Buku saldo cuti' });
  await expect(ledger.getByTestId('ledger-name')).toHaveText('Dewi Santika');
  await expect(ledger.getByTestId('ledger-balance')).toHaveText('9 hari');
  await ledger.getByRole('button', { name: '+ Penyesuaian saldo' }).click();
  await ledger.getByLabel('Alasan penyesuaian').fill('Masuk saat libur nasional');
  await ledger.getByRole('button', { name: 'Simpan penyesuaian' }).click();
  await expect(ledger.getByTestId('ledger-balance')).toHaveText('10 hari');
  await expect(ledger.getByTestId('ledger-list')).toContainText('Penyesuaian: Masuk saat libur nasional');

  // HR records sick leave phoned in today.
  await page.getByRole('button', { name: '+ Catat cuti' }).click();
  const form = page.getByRole('region', { name: 'Catat cuti' });
  await form.getByRole('combobox', { name: 'Karyawan' }).click();
  await page.getByRole('option', { name: /Hendra Wijaya/ }).click();
  await form.getByLabel('Mulai cuti').click();
  await page.getByRole('button', { name: 'Hari ini' }).click();
  await form.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByRole('status')).toContainText('dicatat dan langsung disetujui');

  // Team calendar shows December leave (Dewi pending, others approved).
  await expect(page.getByTestId('cal-row').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('lembur: pengajuan dan lembur aktual dari absen', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1600, height: 960 });
  await login(page);
  await page.goto('/hrd/cuti');
  await page.getByRole('tab', { name: 'Lembur' }).click();
  await expect(page.getByTestId('ot-row').first()).toContainText('Yoga Pratama');
  await expect(page.getByRole('region', { name: 'Lembur aktual' })).toContainText(/\dj/);
  if (shots) await page.screenshot({ path: `${shots}/m10-f5-lembur.png`, fullPage: true });
});
