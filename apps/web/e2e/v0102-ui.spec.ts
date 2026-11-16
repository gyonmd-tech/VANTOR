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

test('panel Tanya AI: latar terkunci, Esc menutup dan fokus kembali; /assistant pas satu layar', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await page.goto('/accounting/payables');
  const opener = page.locator('[data-shell-sidebar]').getByTestId('ask-ai');
  await opener.click();
  const panel = page.getByRole('dialog', { name: 'Tanya AI' });
  await expect(panel).toBeVisible();
  // The page behind does not scroll while the panel is open.
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
  await page.mouse.wheel(0, 600);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  if (shots) await page.screenshot({ path: `${shots}/v0102-panel.png` });
  // History view inside the panel, then back.
  await panel.getByRole('button', { name: 'Riwayat percakapan' }).click();
  await expect(panel.getByRole('navigation', { name: 'Riwayat percakapan' })).toBeVisible();
  await panel.getByRole('button', { name: 'Riwayat percakapan' }).click();
  await expect(panel.getByLabel('Pertanyaan untuk Asisten AI')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe('hidden');
  // Ctrl J opens it again.
  await page.keyboard.press('Control+j');
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');

  // /assistant: exactly one screen tall; history on the right.
  await page.goto('/assistant');
  await expect(page.getByRole('heading', { name: 'Asisten AI' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Riwayat percakapan' })).toBeVisible();
  const box = (await page.getByRole('navigation', { name: 'Riwayat percakapan' }).boundingBox())!;
  expect(box.x).toBeGreaterThan(1000);
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(1);
  if (shots) await page.screenshot({ path: `${shots}/v0102-assistant.png` });
});

test('Kantor 3D: layar penuh tanpa sidebar (tombol & F), bar kontrol, keluar lagi', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await page.goto('/office');
  await expect(page.getByTestId('office-scene').locator('canvas')).toBeVisible({ timeout: 60_000 });
  // The page fits the screen (the narrator is no longer cut off below).
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(1);
  await expect(page.getByRole('toolbar', { name: 'Kontrol putar' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Tanggal' })).toBeVisible();
  await page.getByRole('button', { name: /^Layar penuh/ }).click();
  await expect(page.getByRole('button', { name: /Keluar layar penuh/ })).toBeVisible();
  await expect(page.locator('[data-shell-sidebar]')).toBeHidden();
  await page.waitForTimeout(1500);
  if (shots) await page.screenshot({ path: `${shots}/v0102-office-full.png` });
  await page.getByRole('button', { name: /Keluar layar penuh/ }).click();
  await expect(page.locator('[data-shell-sidebar]')).toBeVisible();
  // F toggles it from the keyboard.
  await page.locator('body').press('f');
  await expect(page.locator('[data-shell-sidebar]')).toBeHidden();
  await page.getByRole('button', { name: /Keluar layar penuh/ }).click();
  await expect(page.locator('[data-shell-sidebar]')).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/v0102-office.png` });
});
