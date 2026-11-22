import { expect, test, type Page } from '@playwright/test';

// M10 F8 (ADR-039): the full request loop in the preview — the employee submits from Absensi, the
// supervisor approves in Tim saya, HR approves in HRD › Cuti & lembur, and the balance + notification
// follow. Preview data lives in the tab's memory, so pages are switched with client-side navigation.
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
/** Client-side navigation keeps the in-memory preview data. */
async function go(page: Page, path: string) {
  await page.evaluate((p) => (window as unknown as { next: { router: { push: (p: string) => void } } }).next.router.push(p), path);
  await page.waitForURL((u) => u.pathname === path, { timeout: 120_000 });
}

test('cuti: karyawan ajukan → atasan setujui → HR setujui → saldo & notifikasi', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(420_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  await page.goto('/absensi/saya');
  const before = Number((await page.getByTestId('my-leave').innerText()).match(/(\d+) hari/)![1]);

  await go(page, '/absensi/ajukan');
  await expect(page.getByTestId('leave-month').filter({ visible: true })).not.toBeEmpty();
  const days = page.getByTestId('leave-day').filter({ visible: true });
  await days.nth(7).click();
  await days.nth(12).click();
  const summary = page.getByTestId('leave-summary');
  await expect(summary).toContainText('jatah cuti yang terpakai');
  const used = Number((await summary.innerText()).match(/terpakai cuma (\d+) hari/)![1]);
  expect(used).toBeGreaterThan(3);
  if (shots) await page.screenshot({ path: `${shots}/m10-f8-ajukan-cuti.png`, fullPage: true });
  await page.getByRole('button', { name: /^Kirim ke/ }).click();
  await expect(page.getByTestId('sent')).toContainText('Cuti & izin terkirim');
  await expect(page.getByTestId('my-request').first()).toContainText('Menunggu atasan');

  // Supervisor (Fitri) approves step 1 in Tim saya.
  await go(page, '/absensi/tim');
  const card = page.getByTestId('approval').filter({ hasText: 'Dewi Santika' }).filter({ hasText: `${used} hari` }).last();
  await expect(card).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/m10-f8-tim.png`, fullPage: true });
  await card.getByRole('button', { name: 'Setujui' }).click();
  await expect(page.getByRole('status')).toContainText('diteruskan ke HR');

  // HR approves step 2.
  await go(page, '/hrd/cuti');
  const row = page.getByTestId('leave-row').filter({ hasText: 'Dewi Santika' }).filter({ has: page.getByRole('button', { name: 'Setujui' }) }).last();
  await row.getByRole('button', { name: 'Setujui' }).click();
  await expect(page.getByRole('status')).toContainText('Cuti Dewi Santika disetujui');

  // Back on the phone: balance went down and the notification is there.
  await go(page, '/absensi/saya');
  await expect(page.getByTestId('my-leave')).toContainText(`${before - used} hari`);
  await expect(page.getByTestId('notification').first()).toContainText('Cuti disetujui');
  if (shots) await page.screenshot({ path: `${shots}/m10-f8-saya.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test('tukar shift (rekan setuju), tolak dengan alasan, dan ubah data dicek HR', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(420_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page.goto('/absensi/ajukan');
  await expect(page.getByTestId('leave-month').filter({ visible: true })).not.toBeEmpty();

  // Swap shift: the colleague agrees first, then it waits for the supervisor.
  await page.getByRole('radio', { name: 'Tukar shift' }).click();
  await page.getByRole('radiogroup', { name: 'Rekan' }).getByRole('radio').and(page.locator(':not([disabled])')).first().click();
  await expect(page.getByTestId('swap-summary')).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/m10-f8-tukar.png`, fullPage: true });
  await page.getByRole('button', { name: /^Kirim ke/ }).click();
  await expect(page.getByTestId('sent')).toContainText('Tukar shift terkirim');
  const swap = page.getByTestId('my-request').filter({ hasText: 'Tukar shift' }).first();
  await swap.getByRole('button', { name: /Pratinjau: setujui sebagai/ }).click();
  await expect(swap).toContainText('Menunggu atasan');

  // Supervisor rejects it — a reason is required.
  await go(page, '/absensi/tim');
  const card = page.getByTestId('approval').filter({ hasText: 'Tukar shift' }).filter({ hasText: 'Dewi Santika' }).last();
  await card.getByRole('button', { name: 'Tolak' }).click();
  await expect(card.getByRole('button', { name: 'Tolak' }).last()).toBeDisabled();
  await card.getByRole('button', { name: 'Sudah banyak yang libur' }).click();
  await card.getByRole('button', { name: 'Tolak' }).last().click();
  await expect(page.getByRole('status')).toContainText('ditolak');

  // Personal data change → HR approves → applied.
  await go(page, '/absensi/saya');
  await expect(page.getByTestId('notification').first()).toContainText('belum bisa disetujui');
  await page.getByRole('button', { name: 'Ubah Nomor HP' }).click();
  await page.getByLabel('Nomor HP baru').fill('0812 9999 1234');
  await page.getByRole('button', { name: 'Kirim ke HR' }).click();
  await expect(page.getByTestId('data-row').first()).toContainText('Menunggu dicek HR');
  if (shots) await page.screenshot({ path: `${shots}/m10-f8-data.png`, fullPage: true });

  await page.setViewportSize({ width: 1280, height: 900 });
  await go(page, '/hrd/cuti');
  await page.getByRole('tab', { name: 'Ubah data' }).click();
  const req = page.getByTestId('data-request').filter({ hasText: '0812 9999 1234' });
  await req.getByRole('button', { name: 'Setujui' }).click();
  await expect(req).toContainText('Disetujui');

  await page.setViewportSize({ width: 390, height: 844 });
  await go(page, '/absensi/saya');
  await expect(page.getByTestId('data-row').first()).toContainText('0812 9999 1234');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
