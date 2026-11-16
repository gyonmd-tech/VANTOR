import { expect, test } from '@playwright/test';

// M9a (ADR-033): the Kantor 3D page draws the office from the shared layout; a room opens its module.
const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };
const shots = process.env.PROFILE_SHOTS;

test('Kantor 3D: kantor tampil, mode kualitas, klik ruangan → modul', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(admin.username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(admin.password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 90_000 });

  await page.goto('/office');
  const scene = page.getByTestId('office-scene');
  await expect(scene.locator('canvas')).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(2500); // first frames + shadows
  if (shots) await page.screenshot({ path: `${shots}/m9a-office-hd.png` });

  await page.getByRole('button', { name: 'Retro' }).click();
  await expect(page.getByRole('button', { name: 'Retro' })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(800);
  if (shots) await page.screenshot({ path: `${shots}/m9a-office-retro.png` });
  await page.getByRole('button', { name: 'HD' }).click();

  // The middle of the default view is the store / lobby area: a room card with its module opens.
  const box = (await scene.boundingBox())!;
  await page.waitForTimeout(800);
  // The store floor, left of its shelves in the default view.
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5);
  const label = page.getByTestId('office-hover');
  await expect(label).toHaveText('Toko'); // the room under the pointer
  await page.mouse.down();
  await page.mouse.up();
  const card = page.getByRole('dialog', { name: 'Toko' });
  await expect(card).toBeVisible();
  await expect(card.getByRole('link', { name: /Buka Toko › Sesi kasir/ })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/m9a-office-room.png` });
});
