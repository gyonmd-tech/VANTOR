import { expect, test, type Page } from '@playwright/test';

// M10 B4: HRD › Jadwal on the API — the week comes from the server, a change is a draft until
// "Terbitkan", and after publishing it survives a reload (stored, not sample data).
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

test('jadwal dari server: ubah → draf → terbitkan → tetap setelah dimuat ulang', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(240_000);
  await page.addInitScript(() => window.localStorage.setItem('vantor.hr.data', 'api'));
  await page.setViewportSize({ width: 1600, height: 960 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);

  const weekCall = page.waitForResponse((r) => r.url().includes('/api/v1/hr/schedule?') && r.status() === 200, { timeout: 90_000 });
  await page.goto('/hrd/jadwal');
  await weekCall;
  await expect(page.getByTestId('hr-preview-banner')).toHaveCount(0);
  await page.getByRole('button', { name: 'Minggu berikutnya' }).click();
  const cell = page.getByTestId('shift-cell').nth(3);
  await expect(cell).toBeVisible();
  expect((await page.getByTestId('shift-cell').count()) % 7).toBe(0);

  // Pick a shift different from what is there now, so the run repeats cleanly.
  const target = /Middle/.test((await cell.textContent()) ?? '') ? 'Pagi' : 'Middle';
  const put = page.waitForResponse((r) => r.url().endsWith('/api/v1/hr/schedule') && r.request().method() === 'PUT');
  await cell.click();
  await page.getByRole('menu', { name: 'Pilih shift' }).getByRole('menuitem', { name: new RegExp(target) }).click();
  expect((await put).status()).toBe(200);
  await expect(page.getByTestId('draft-badge')).toContainText('perubahan belum terbit');
  await expect(cell).toContainText(target);
  if (shots) await page.screenshot({ path: `${shots}/m10-b4-jadwal-api.png`, fullPage: true });

  const pub = page.waitForResponse((r) => r.url().endsWith('/api/v1/hr/schedule/publish'));
  await page.getByRole('button', { name: 'Terbitkan' }).click();
  expect((await pub).status()).toBe(200);
  await expect(page.getByText('Sudah terbit — karyawan bisa melihat')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Minggu berikutnya' }).click();
  await expect(page.getByTestId('shift-cell').nth(3)).toContainText(target);
  await expect(page.getByTestId('draft-badge')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('pengaturan dari server: ubah shift tersimpan; hapus libur tersimpan', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(240_000);
  await page.addInitScript(() => window.localStorage.setItem('vantor.hr.data', 'api'));
  await page.setViewportSize({ width: 1600, height: 960 });
  await login(page);
  const nav = page.getByRole('navigation', { name: 'Bagian pengaturan' });

  // Shift "Middle": renamed, saved on the server (survives a reload), then put back.
  await page.goto('/hrd/pengaturan');
  await nav.getByRole('link', { name: /Shift & pola kerja/ }).click();
  const row = page.getByTestId('shift-row').filter({ has: page.getByLabel('Nama shift Middle') });
  await expect(row).toHaveCount(1);
  const name = row.getByLabel('Nama shift Middle');
  await name.fill('Middle uji');
  const patch = page.waitForResponse((r) => r.url().includes('/api/v1/hr/shifts/') && r.request().method() === 'PATCH');
  await row.getByRole('button', { name: 'Simpan' }).click();
  expect((await patch).status()).toBe(200);
  await page.reload();
  await nav.getByRole('link', { name: /Shift & pola kerja/ }).click();
  await expect(page.getByLabel('Nama shift Middle uji')).toHaveValue('Middle uji');
  const back = page.getByTestId('shift-row').filter({ has: page.getByLabel('Nama shift Middle uji') });
  await back.getByLabel('Nama shift Middle uji').fill('Middle');
  const patch2 = page.waitForResponse((r) => r.url().includes('/api/v1/hr/shifts/') && r.request().method() === 'PATCH');
  await back.getByRole('button', { name: 'Simpan' }).click();
  expect((await patch2).status()).toBe(200);

  // Holiday: remove next year's Hari Buruh in the UI, check it stays gone, then restore it.
  const next = Number((await (await page.request.get('/api/v1/hr/lookups')).json()).today.slice(0, 4)) + 1;
  await nav.getByRole('link', { name: /Kalender libur/ }).click();
  await page.getByRole('tab', { name: String(next) }).click();
  const del = page.waitForResponse((r) => r.url().endsWith(`/api/v1/hr/holidays/${next}-05-01`) && r.request().method() === 'DELETE');
  await page.getByRole('button', { name: 'Hapus Hari Buruh' }).click();
  expect((await del).status()).toBe(200);
  await page.reload();
  await nav.getByRole('link', { name: /Kalender libur/ }).click();
  await page.getByRole('tab', { name: String(next) }).click();
  await expect(page.getByTestId('holiday-list')).not.toContainText('Hari Buruh');
  const csrf = (await page.context().cookies()).find((c) => /csrf/i.test(c.name))?.value ?? '';
  const restore = await page.request.post('/api/v1/hr/holidays', { data: { date: `${next}-05-01`, name: 'Hari Buruh', kind: 'NASIONAL' }, headers: { 'x-csrf-token': csrf } });
  expect(restore.status()).toBe(201);
});
