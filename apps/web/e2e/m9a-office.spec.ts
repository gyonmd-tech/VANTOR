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

test('Kantor 3D: replay satu hari berjalan dan karakter bereaksi', async ({ page }) => {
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
  await expect(page.getByTestId('office-scene').locator('canvas')).toBeVisible({ timeout: 60_000 });
  const dates = page.getByRole('combobox', { name: 'Tanggal' });
  await page.waitForTimeout(1500);
  test.skip((await dates.locator('option').count()) === 0, 'no replay data (run dbt on this database)');
  const clock = page.getByTestId('office-clock');
  await expect(clock).toHaveText(/^0[7-9][.:]\d\d/, { timeout: 15_000 });
  await page.getByRole('button', { name: '×3600' }).click();
  await expect(clock).not.toHaveText(/^0[7-9]/, { timeout: 15_000 }); // the scene clock runs
  await page.getByRole('button', { name: 'Jeda' }).click();
  const day = await dates.inputValue();
  await page.getByRole('slider', { name: 'Jam' }).fill(String(Date.parse(`${day}T09:30:00+07:00`)));
  await expect(clock).toHaveText(/^09[.:]3\d/);
  await page.waitForTimeout(1200);
  if (shots) await page.screenshot({ path: `${shots}/m9a-office-replay-0930.png` });
  await page.getByRole('slider', { name: 'Jam' }).fill(String(Date.parse(`${day}T17:30:00+07:00`)));
  await page.waitForTimeout(1200);
  if (shots) await page.screenshot({ path: `${shots}/m9a-office-replay-1730.png` });

  // HUD: name tags, narrator, missions; the Tim list follows a role and opens its card.
  await expect(page.getByRole('button', { name: /^Kasir: / })).toBeVisible();
  await expect(page.getByText(/Vantor AI · /)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Misi hari ini' })).toBeVisible();
  await page.getByLabel('Tim').getByRole('button', { name: /^Direktur/ }).click();
  const card = page.getByRole('dialog', { name: 'Direktur' });
  await expect(card).toBeVisible();
  await expect(card.getByRole('link', { name: /Buka Analitik › Penjualan/ })).toBeVisible();
  await page.getByRole('button', { name: 'Putar' }).click();
  await page.waitForTimeout(2500);
  if (shots) await page.screenshot({ path: `${shots}/m9a-office-hud.png` });
});
