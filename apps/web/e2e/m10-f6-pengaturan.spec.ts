import { expect, test, type Page } from '@playwright/test';

// M10 F6 (ADR-039): HRD settings (9 sections that really change the sample data), the sensitive
// access log with its "needs a look" card, and the setup checklist.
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

test('pengaturan HRD: jenis cuti, aturan absen, libur, shift, persetujuan, kolom, mesin, akses', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1600, height: 960 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 200));
  });
  await login(page);
  const nav = page.getByRole('navigation', { name: 'Bagian pengaturan' });

  // Leave types: the example follows the switches; saving keeps it.
  await page.goto('/hrd/pengaturan');
  await expect(page.getByTestId('leave-type-row')).toHaveCount(11);
  await expect(page.getByTestId('leave-type-name')).toHaveText('Cuti tahunan');
  await expect(page.getByTestId('leave-examples')).toContainText('ditolak otomatis');
  await page.getByRole('switch', { name: 'Boleh minus' }).click();
  await expect(page.getByTestId('leave-examples')).toContainText('saldo jadi −2');
  await page.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByText('Tersimpan.')).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/m10-f6-jenis-cuti.png`, fullPage: true });

  // Attendance rules: grace 5 → 10 minutes, shown in the section list.
  await nav.getByRole('link', { name: /Aturan absen/ }).click();
  await page.getByLabel('Toleransi telat').fill('10');
  await page.getByRole('region', { name: 'Aturan absen' }).getByRole('button', { name: 'Simpan' }).click();
  await expect(nav).toContainText('toleransi 10 mnt');

  // Holidays: next year empty → fill an estimate from this year.
  await nav.getByRole('link', { name: /Kalender libur/ }).click();
  await page.getByRole('tab').last().click();
  if (await page.getByTestId('holiday-empty').count()) await page.getByRole('button', { name: /Isi perkiraan dari/ }).click();
  await expect(page.getByTestId('holiday-list').getByRole('listitem').first()).toBeVisible();

  // Shifts listed; approval rule: leave over 1 day needs HR → 2-day leave goes to HR.
  await nav.getByRole('link', { name: /Shift & pola kerja/ }).click();
  await expect(page.getByTestId('shift-row')).toHaveCount(8);
  await nav.getByRole('link', { name: /Alur persetujuan/ }).click();
  await page.getByLabel('Cuti perlu HR di atas').fill('1');
  await expect(page.getByTestId('approval-preview').getByRole('listitem').first()).not.toContainText('HR');
  await expect(page.getByTestId('approval-preview').getByRole('listitem').nth(1)).toContainText('Cuti 2 hari');
  await expect(page.getByTestId('approval-preview').getByRole('listitem').nth(1)).toContainText('HR');
  await page.getByRole('button', { name: 'Simpan' }).click();
  await expect(nav).toContainText('cuti > 1 hari');

  // Custom field.
  await nav.getByRole('link', { name: /Kolom tambahan/ }).click();
  await page.getByRole('button', { name: 'Tambah kolom' }).click();
  await expect(page.getByRole('status')).toContainText('Sertifikat K3');
  await expect(page.getByTestId('custom-field-row').filter({ hasText: 'Sertifikat K3' })).toHaveCount(1);

  // Machines: take a suggestion → one fewer unmapped ID.
  await nav.getByRole('link', { name: /Mesin absensi/ }).click();
  await expect(page.getByTestId('unmapped-count')).toHaveText('3 belum');
  await page.getByRole('button', { name: 'Pakai saran' }).first().click();
  await expect(page.getByTestId('unmapped-count')).toHaveText('2 belum');

  // Access matrix.
  await nav.getByRole('link', { name: /Akses data sensitif/ }).click();
  await expect(page.getByTestId('access-matrix')).toContainText('Manajer HRD');
  expect(errors).toEqual([]);
});

test('log akses & panduan mulai', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 960 });
  await login(page);
  await page.goto('/hrd/log-akses');
  await expect(page.getByTestId('access-row')).toHaveCount(8);
  const alert = page.getByRole('region', { name: 'Perlu dicek' });
  await expect(alert).toContainText('Rudi Santoso');
  if (shots) await page.screenshot({ path: `${shots}/m10-f6-log.png`, fullPage: true });
  await alert.getByRole('button', { name: 'Tandai wajar' }).click();
  await expect(page.getByTestId('no-alerts')).toBeVisible();
  await page.getByRole('button', { name: /^Tanpa alasan/ }).click();
  await expect(page.getByTestId('access-row')).toHaveCount(1);

  await page.goto('/hrd/mulai');
  await expect(page.getByTestId('setup-step')).toHaveCount(5);
  await expect(page.getByTestId('setup-progress')).toContainText('4/5');
  await expect(page.getByRole('button', { name: /Kirim lewat WhatsApp/ })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/m10-f6-mulai.png`, fullPage: true });
});
