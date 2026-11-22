import { expect, test } from '@playwright/test';

// Kantor 3D rooms & skins (design 2026-11-18): the east wing's new rooms are in the scene and
// pickable, the HRD room opens its module, and the room theme can be switched (and is kept).
const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };
const shots = process.env.PROFILE_SHOTS;

test('ruangan baru bisa dipilih, HRD membuka modulnya, tema bisa diganti', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(admin.username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(admin.password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 90_000 });
  await page.goto('/office');
  const scene = page.getByTestId('office-scene');
  await expect(scene.locator('canvas')).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  if (shots) await page.screenshot({ path: `${shots}/office-rooms-modern.png` });

  // Hover picking needs a working WebGL raycast; CI renders without a GPU and never shows the
  // hover label, so the sweep only runs locally (TD: run it on a GPU runner). Themes are checked everywhere.
  if (!process.env.CI) {
    // Sweep the view: every new room shows up under the pointer somewhere.
    const box = (await scene.boundingBox())!;
    const label = page.getByTestId('office-hover');
    // Coarse grid first, then the cells in between; stop as soon as every room is found. Each move
    // re-renders the scene, which is slow on CI (software WebGL), so the full sweep is the last resort.
    const rooms = ['Ruang kerja petak', 'Ruang HRD', 'Lobi', 'Kantin', 'Ruang olahraga', 'Kamar mandi'];
    const cells: [number, number][] = [];
    for (const step of [4, 2, 1])
      for (let iy = 2; iy <= 16; iy += step)
        for (let ix = 2; ix <= 22; ix += step) if (!cells.some(([a, b]) => a === ix && b === iy)) cells.push([ix, iy]);
    const found = new Map<string, [number, number]>();
    for (const [ix, iy] of cells) {
      if (rooms.every((r) => found.has(r))) break;
      const x = box.x + (box.width * ix) / 24, y = box.y + (box.height * iy) / 18;
      await page.mouse.move(x, y);
      const t = (await label.count()) ? (await label.textContent())?.trim() : '';
      if (t && !found.has(t)) found.set(t, [x, y]);
    }
    for (const name of rooms) expect([...found.keys()], name).toContain(name);

    const [hx, hy] = found.get('Ruang HRD')!;
    await page.mouse.move(hx, hy);
    await page.mouse.down();
    await page.mouse.up();
    const card = page.getByRole('dialog', { name: 'Ruang HRD' });
    await expect(card).toBeVisible();
    await expect(card.getByRole('link', { name: /HRD › Dasbor/ })).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/office-rooms-hrd.png` });
    await page.keyboard.press('Escape');

  }

  for (const [id, name] of [['malam', 'Malam'], ['kayu', 'Kayu hangat'], ['tropis', 'Tropis']] as const) {
    await page.getByLabel('Tema ruangan').selectOption(id);
    await expect(page.getByLabel('Tema ruangan')).toHaveValue(id);
    await page.waitForTimeout(800);
    if (shots) await page.screenshot({ path: `${shots}/office-rooms-${id}.png` });
    expect(name).toBeTruthy();
  }
  await page.reload();
  await expect(page.getByLabel('Tema ruangan')).toHaveValue('tropis', { timeout: 60_000 });
  await page.getByLabel('Tema ruangan').selectOption('modern');
  expect(errors).toEqual([]);
});
