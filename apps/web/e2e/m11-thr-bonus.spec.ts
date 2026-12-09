import { expect, test, type Page } from '@playwright/test';

// v0.12.3 E2E: Struktur & tarif › Bonus & THR (a bonus rule and the THR keywords), the dashboard's bonus
// preview → a BONUS cycle (then removed, so the run can repeat), the THR option and proposals, and the
// religion field on a salary profile. The THR/bonus calculation itself is covered by m11-thr-bonus.int.ts.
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

test('THR & bonus: aturan, pratinjau, siklus bonus, agama di profil', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1600, height: 960 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  const name = `Bonus E2E ${Date.now().toString(36)}`;

  // 1) A × months-of-pay rule for grade II, from 12 months of tenure.
  await page.goto('/hrd/penggajian/struktur');
  await page.getByRole('tab', { name: 'Bonus & THR' }).filter({ visible: true }).click();
  await expect(page.getByTestId('thr-settings')).toContainText('Islam');
  await page.getByTestId('bonus-new-MULTIPLE').click();
  const editor = page.getByTestId('bonus-editor');
  await editor.getByTestId('bonus-name').fill(name);
  await editor.getByLabel('Kelipatan Gol. II', { exact: true }).fill('1');
  await editor.getByTestId('bonus-save').click();
  await expect(page.getByTestId('bonus-rules')).toContainText(name);
  if (shots) await page.screenshot({ path: `${shots}/m11-bonus-aturan.png`, fullPage: true });

  // 2) Preview from the dashboard, then a BONUS cycle.
  await page.goto('/hrd/penggajian');
  await page.getByTestId('open-bonus').filter({ visible: true }).click();
  await page.getByTestId('bonus-rule').selectOption({ label: `${name} · × bulan gaji` });
  await page.getByTestId('bonus-preview').click();
  const table = page.getByTestId('bonus-preview-table');
  await expect(table).toContainText('orang dapat bonus');
  await expect(table).toContainText('Gol. II');
  if (shots) await page.screenshot({ path: `${shots}/m11-bonus-pratinjau.png` });
  await page.getByTestId('bonus-create').click();
  await expect(page.getByTestId('run-title').filter({ visible: true })).toContainText(name);
  const line = page.getByTestId('pay-line').filter({ visible: true }).first();
  await line.click();
  await expect(page.getByTestId('line-panel').filter({ visible: true })).toContainText(name);
  await page.getByRole('button', { name: 'Hapus draf' }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/hrd\/penggajian$/);

  // 3) THR is offered in the start dialog; proposals show only when a holiday is near.
  await page.getByTestId('start-run').filter({ visible: true }).click();
  await page.getByRole('tab', { name: 'THR' }).click();
  await expect(page.getByTestId('thr-holiday')).toBeVisible();
  await page.getByRole('button', { name: 'Batal' }).click();

  // 4) Religion on a salary profile.
  await page.goto('/hrd/penggajian/profil');
  await page.getByTestId('profile-row').filter({ visible: true }).first().click();
  await expect(page.getByTestId('profile-religion')).toBeVisible();

  // Tidy up: archive the rule.
  await page.goto('/hrd/penggajian/struktur');
  await page.getByRole('tab', { name: 'Bonus & THR' }).filter({ visible: true }).click();
  await page.getByTestId('bonus-rules').locator('article').filter({ hasText: name }).getByRole('button', { name: 'Arsipkan' }).click();
  await expect(page.getByTestId('bonus-rules')).not.toContainText(name);
  expect(errors).toEqual([]);
});
