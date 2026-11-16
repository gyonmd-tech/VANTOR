import { expect, test } from '@playwright/test';

// M8 (ADR-031): the five Analitik pages render from the dbt marts with their freshness, period switch and charts.
const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };
const shots = process.env.PROFILE_SHOTS;

test('Analitik: lima halaman tampil dengan waktu data, periode, dan grafik', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(admin.username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(admin.password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 90_000 });

  for (const [slug, title] of [
    ['sales', 'Penjualan'],
    ['stock', 'Stok'],
    ['finance', 'Piutang & kas'],
    ['store', 'Toko & kasir'],
    ['delivery', 'Pengiriman'],
  ] as const) {
    await page.goto(`/analytics/${slug}`);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.getByText(/Data per |Belum ada data analitik/)).toBeVisible();
    await expect(page.getByRole('group', { name: 'Periode' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Ringkasan' })).toBeVisible();
    // The sidebar follows the Analitik workspace.
    await expect(page.getByTestId('workspace-switch')).toContainText('Analitik');
    if (shots) await page.screenshot({ path: `${shots}/analytics-${slug}.png`, fullPage: true });
  }
  // List pages carry a summary strip: live numbers + a trend from the marts (D11).
  for (const path of ['/purchasing/orders', '/sales/orders', '/distribution/trips', '/store/sessions', '/inventory']) {
    await page.goto(path);
    await expect(page.getByRole('region', { name: 'Ringkasan' })).toBeVisible();
  }
  if (shots) await page.goto('/purchasing/orders').then(() => page.waitForTimeout(1500)).then(() => page.screenshot({ path: `${shots}/strip-po.png` }));
  // Forecast proposals: approve one (DP-R04: a person decides).
  await page.goto('/analytics/stock');
  const box = page.getByRole('checkbox', { name: /^Pilih / }).first();
  if (await box.count()) {
    await box.check();
    await page.getByRole('button', { name: /Setujui 1 terpilih/ }).click();
    await expect(page.getByRole('status').filter({ hasText: '1 disetujui' })).toBeVisible();
  }
  if (shots) await page.screenshot({ path: `${shots}/analytics-stock-proposals.png`, fullPage: true });
  await page.goto('/analytics/sales');
  await page.getByRole('button', { name: '30 hari' }).click();
  await expect(page.getByRole('button', { name: '30 hari' })).toHaveAttribute('aria-pressed', 'true');
});
