import { expect, test, type Page } from '@playwright/test';

// v0.10.2 (ADR-036): floating sidebar, workspace picker in place, Tanya AI panel, /assistant, Kantor 3D full screen.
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

test('sidebar mengambang: ciut/lebar diingat, pindah ruang kerja dari sidebar', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  await login(page);
  await page.goto('/accounting/payables');
  const sidebar = page.locator('[data-shell-sidebar]');
  await expect(sidebar.getByRole('button', { name: 'Ciutkan sidebar' })).toBeVisible();
  await expect(sidebar.getByTestId('workspace-switch')).toContainText('Keuangan');
  if (shots) await page.screenshot({ path: `${shots}/v0102-sidebar-wide.png` });

  // Workspace picker opens in place and moves to another workspace.
  await sidebar.getByTestId('workspace-switch').click();
  const menu = page.getByRole('menu', { name: 'Ruang kerja' });
  await expect(menu.getByRole('menuitem', { name: 'Semua ruang kerja' })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/v0102-sidebar-picker.png` });
  await menu.getByRole('menuitem', { name: /Gudang/ }).click();
  await expect(page).toHaveURL(/\/inventory/);
  await expect(sidebar.getByTestId('workspace-switch')).toContainText('Gudang');

  // Collapse → dock; remembered after a reload; expand again.
  await sidebar.getByRole('button', { name: 'Ciutkan sidebar' }).click();
  await expect(sidebar.getByRole('button', { name: 'Lebarkan sidebar' })).toBeVisible();
  await page.waitForTimeout(400);
  expect((await sidebar.boundingBox())!.width).toBeLessThan(90);
  if (shots) await page.screenshot({ path: `${shots}/v0102-sidebar-rail.png` });
  await page.reload();
  await expect(sidebar.getByRole('button', { name: 'Lebarkan sidebar' })).toBeVisible();
  await sidebar.getByRole('button', { name: 'Lebarkan sidebar' }).click();
  await page.waitForTimeout(400);
  expect((await sidebar.boundingBox())!.width).toBeGreaterThan(260);
  expect(errors).toEqual([]);
});
