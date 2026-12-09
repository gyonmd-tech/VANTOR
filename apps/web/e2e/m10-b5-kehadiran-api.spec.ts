import { randomBytes } from 'node:crypto';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

// M10 B5: Kehadiran, Rekap and the Absensi phone screens on the API. The employee test account
// (Dewi Santika from the HR demo seed) gets a fresh random password each run through the admin's
// "reset password", so no password is stored anywhere.
const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };
const shots = process.env.PROFILE_SHOTS;

async function login(page: Page, username: string, password: string) {
  await page.addInitScript(() => window.localStorage.setItem('vantor.hr.data', 'api'));
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 90_000 });
}
async function csrf(page: Page) {
  return (await page.context().cookies()).find((c) => /csrf/i.test(c.name))?.value ?? '';
}

test('kehadiran & rekap dari server', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 960 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page, admin.username, admin.password);

  const days = page.waitForResponse((r) => r.url().includes('/api/v1/hr/attendance/days') && r.status() === 200, { timeout: 90_000 });
  await page.goto('/hrd/kehadiran');
  await days;
  await expect(page.getByTestId('board-row').first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Mesin absensi' })).toContainText('MSN-CKR-01');
  if (shots) await page.screenshot({ path: `${shots}/m10-b5-kehadiran-api.png`, fullPage: true });

  const recap = page.waitForResponse((r) => r.url().includes('/api/v1/hr/attendance/recap/') && r.status() === 200, { timeout: 90_000 });
  await page.goto('/hrd/rekap');
  await recap;
  // Whether Dewi has an issue last month depends on the day the demo data was seeded: show everyone, find her.
  await page.getByRole('group', { name: 'Tampilkan' }).filter({ visible: true }).getByRole('button', { name: /Semua/ }).click();
  await page.getByLabel('Cari karyawan').filter({ visible: true }).fill('Dewi Santika');
  await expect(page.getByTestId('recap-row').filter({ hasText: 'Dewi Santika' })).toHaveCount(1, { timeout: 60_000 });
  expect(errors).toEqual([]);
});

/** Makes sure Dewi has an account and a shift today; returns her username and a fresh password. */
async function prepareEmployee(req: APIRequestContext, token: string): Promise<{ username: string; password: string }> {
  const h = { 'x-csrf-token': token };
  const emps = (await (await req.get('/api/v1/hr/employees')).json()) as { id: string; name: string; userId: string | null }[];
  const dewi = emps.find((e) => e.name === 'Dewi Santika');
  expect(dewi, 'Dewi Santika from db:seed:hr').toBeTruthy();
  let userId = dewi!.userId;
  if (!userId) {
    const r = await req.post(`/api/v1/hr/employees/${dewi!.id}/account`, { data: { username: 'dewi.santika' }, headers: h });
    expect(r.status()).toBe(201);
    userId = ((await r.json()) as { userId: string }).userId;
  }
  const users = (await (await req.get('/api/v1/users', { params: { q: 'dewi', pageSize: 200 } })).json()) as { data: { id: string; username: string }[] };
  const list = users.data;
  const username = list.find((u) => u.id === userId)!.username;
  const password = `Vt-${randomBytes(12).toString('base64url')}9a`;
  expect((await req.post(`/api/v1/users/${userId}/reset-password`, { data: { password }, headers: h })).status()).toBeLessThan(300);

  // A middle shift today, published, so the phone has something to clock in to.
  const L = (await (await req.get('/api/v1/hr/lookups')).json()) as { today: string; shifts: { id: string; code: string }[] };
  const m = L.shifts.find((s) => s.code === 'M')!;
  const cur = (await (await req.get('/api/v1/hr/schedule', { params: { from: L.today, to: L.today, employeeIds: dewi!.id } })).json()) as { shiftId: string | null }[];
  if (cur[0]?.shiftId !== m.id) {
    await req.put('/api/v1/hr/schedule', { data: { employeeId: dewi!.id, date: L.today, shiftId: m.id }, headers: h });
    await req.post('/api/v1/hr/schedule/publish', { headers: h });
  }
  // The phone reads the published schedule: a shift that is only in HR's draft would show "Libur".
  const draft = (await (await req.get('/api/v1/hr/schedule/draft')).json()) as { changes?: unknown[] };
  if (draft.changes?.length) await req.post('/api/v1/hr/schedule/publish', { headers: h });
  return { username, password };
}

async function employeePage(browser: Browser, creds: { username: string; password: string }) {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, locale: 'id-ID' });
  const page = await ctx.newPage();
  await login(page, creds.username, creds.password);
  return page;
}

test('absensi HP dari server: absen tercatat, riwayat dari server', async ({ page, browser }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(300_000);
  await login(page, admin.username, admin.password);
  const creds = await prepareEmployee(page.request, await csrf(page));

  const p = await employeePage(browser, creds);
  const errors: string[] = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const failed: string[] = [];
  p.on('response', (r) => void (r.status() >= 400 && r.url().includes('/api/') && failed.push(`${r.status()} ${r.url()}`)));
  const today = p.waitForResponse((r) => r.url().includes('/api/v1/absensi/today') && r.status() === 200, { timeout: 90_000 });
  await p.goto('/absensi');
  await today.catch((e: unknown) => {
    throw new Error(`no /absensi/today at ${p.url()}; failed: ${failed.join(' | ')}; ${String(e)}`);
  });
  const button = p.getByTestId('tap-button').filter({ visible: true });
  await expect(button).toBeVisible();
  const label = (await button.textContent()) ?? '';
  if (/Masuk kerja|Pulang kerja/.test(label)) {
    const tap = p.waitForResponse((r) => r.url().endsWith('/api/v1/absensi/tap'));
    await button.click();
    const res = await tap;
    expect(res.status()).toBe(200);
    expect(((await res.json()) as { ok: boolean }).ok).toBe(true);
    if (/Masuk kerja/.test(label)) await expect(button).toContainText('Pulang kerja');
    else await expect(p.getByTestId('headline')).toContainText('Sudah pulang');
  }
  if (shots) await p.screenshot({ path: `${shots}/m10-b5-absensi-api.png` });
  // The tap is on the server: HR's board for today shows it.
  const evs = (await (await page.request.get('/api/v1/hr/attendance/events', { params: { date: new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10) } })).json()) as { source: string }[];
  expect(evs.some((e) => e.source === 'HP')).toBe(true);

  const hist = p.waitForResponse((r) => r.url().includes('/api/v1/absensi/days') && r.status() === 200, { timeout: 90_000 });
  await p.goto('/absensi/riwayat');
  await hist;
  await expect(p.locator('span[title]').first()).toBeVisible();
  expect(errors).toEqual([]);
  await p.context().close();
});
