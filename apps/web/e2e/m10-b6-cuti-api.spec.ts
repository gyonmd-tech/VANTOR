import { randomBytes } from 'node:crypto';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

// M10 B6 on the API: Dewi asks for a day of annual leave on her phone → her supervisor Fitri
// approves in Tim saya → HR approves in HRD › Cuti → Dewi's balance drops and she is told.
// Both test accounts get a fresh random password each run (admin reset), never stored. For the run
// the approval rule sends every leave to HR as well (restored afterwards).
const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };
const shots = process.env.PROFILE_SHOTS;
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

async function login(page: Page, username: string, password: string) {
  await page.addInitScript(() => window.localStorage.setItem('vantor.hr.data', 'api'));
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 90_000 });
}
const csrf = async (page: Page) => (await page.context().cookies()).find((c) => /csrf/i.test(c.name))?.value ?? '';

type Emp = { id: string; name: string; userId: string | null; supervisorId: string | null };
/** Account + fresh random password for an employee (created on the first run). */
async function credentials(req: APIRequestContext, h: Record<string, string>, e: Emp, username: string) {
  let userId = e.userId;
  if (!userId) {
    const r = await req.post(`/api/v1/hr/employees/${e.id}/account`, { data: { username }, headers: h });
    expect(r.status()).toBe(201);
    userId = ((await r.json()) as { userId: string }).userId;
  }
  const users = (await (await req.get('/api/v1/users', { params: { q: e.name.split(' ')[0]!, pageSize: 200 } })).json()) as { data: { id: string; username: string }[] };
  const password = `Vt-${randomBytes(12).toString('base64url')}9a`;
  expect((await req.post(`/api/v1/users/${userId}/reset-password`, { data: { password }, headers: h })).status()).toBeLessThan(300);
  return { username: users.data.find((u) => u.id === userId)!.username, password };
}
async function phone(browser: Browser, c: { username: string; password: string }) {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, locale: 'id-ID' });
  const p = await ctx.newPage();
  await login(p, c.username, c.password);
  return p;
}

test('cuti dari server: karyawan ajukan → atasan → HR → saldo & pemberitahuan', async ({ page, browser }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(420_000);
  await page.setViewportSize({ width: 1600, height: 960 });
  await login(page, admin.username, admin.password);
  const req = page.request;
  const h = { 'x-csrf-token': await csrf(page) };

  const emps = (await (await req.get('/api/v1/hr/employees')).json()) as Emp[];
  const dewi = emps.find((e) => e.name === 'Dewi Santika')!;
  const fitri = emps.find((e) => e.id === dewi.supervisorId)!;
  expect(fitri, "Dewi's supervisor from db:seed:hr").toBeTruthy();
  const L = (await (await req.get('/api/v1/hr/lookups')).json()) as { today: string; holidays: { date: string }[]; leaveTypes: { id: string; code: string }[] };
  const annual = L.leaveTypes.find((t) => t.code === 'TAHUNAN')!.id;

  // A free working day next month: a published shift, no holiday, no leave already asked for.
  const next = new Date(Date.UTC(Number(L.today.slice(0, 4)), Number(L.today.slice(5, 7)), 1)).toISOString().slice(0, 7);
  const sched = (await (await req.get('/api/v1/hr/schedule', { params: { from: `${next}-01`, to: `${next}-28`, employeeIds: dewi.id } })).json()) as { date: string; shiftId: string | null }[];
  const taken = ((await (await req.get('/api/v1/hr/requests', { params: { kind: 'CUTI' } })).json()) as { employeeId: string; status: string; leave: { from: string; to: string } }[])
    .filter((r) => r.employeeId === dewi.id && ['MENUNGGU', 'DISETUJUI'].includes(r.status))
    .map((r) => r.leave);
  const free = sched.find((s) => s.shiftId && s.date > L.today && !L.holidays.some((x) => x.date === s.date) && !taken.some((l) => l.from <= s.date && l.to >= s.date))?.date;
  test.skip(!free, 'Dewi has no free working day left next month');

  // Enough balance for one day (a top-up is recorded in her ledger with its reason).
  const bal = (await (await req.get('/api/v1/hr/leave/ledger', { params: { employeeId: dewi.id } })).json()) as { afterPending: number };
  if (bal.afterPending < 1) await req.post('/api/v1/hr/leave/adjust', { data: { employeeId: dewi.id, leaveTypeId: annual, amount: 2, note: 'Uji E2E: tambah saldo' }, headers: h });
  const settings = (await (await req.get('/api/v1/hr/settings')).json()) as { approval: { hrStepForLeaveOverDays: number } };
  await req.patch('/api/v1/hr/settings', { data: { approval: { hrStepForLeaveOverDays: 0 } }, headers: h });
  try {
    const dewiP = await phone(browser, await credentials(req, h, dewi, 'dewi.santika'));
    const fitriP = await phone(browser, await credentials(req, h, fitri, 'fitri.handayani'));

    await dewiP.goto('/absensi/saya');
    const before = Number((await dewiP.getByTestId('my-leave').innerText()).match(/(\d+(?:,5)?) hari/)![1]!.replace(',', '.'));
    await dewiP.goto('/absensi/ajukan');
    await expect(dewiP.getByTestId('leave-month').filter({ visible: true })).not.toBeEmpty();
    const label = `${Number(free!.slice(8))} ${MONTHS[Number(free!.slice(5, 7)) - 1]}`;
    await dewiP.getByTestId('leave-day').filter({ visible: true }).and(dewiP.locator(`[aria-label^="${label}"]`)).click();
    await expect(dewiP.getByTestId('leave-summary')).toContainText('jatah cuti yang terpakai');
    const sent = dewiP.waitForResponse((r) => r.url().endsWith('/api/v1/absensi/requests/leave'));
    await dewiP.getByRole('button', { name: /^Kirim ke/ }).click();
    expect((await sent).status()).toBe(201);
    await expect(dewiP.getByTestId('sent')).toContainText('Cuti & izin terkirim');

    // Supervisor (Fitri, her own account) approves step 1 in Tim saya.
    await fitriP.goto('/absensi/tim');
    const card = fitriP.getByTestId('approval').filter({ hasText: 'Dewi Santika' }).filter({ hasText: 'Cuti' }).last();
    await expect(card).toBeVisible({ timeout: 60_000 });
    if (shots) await fitriP.screenshot({ path: `${shots}/m10-b6-tim-api.png`, fullPage: true });
    const failed: string[] = [];
    fitriP.on('response', (r) => void (r.status() >= 400 && r.url().includes('/api/') && failed.push(`${r.status()} ${r.request().method()} ${r.url()}`)));
    await card.getByRole('button', { name: 'Setujui' }).click();
    await expect(fitriP.getByRole('status'), `failed calls: ${failed.join(' | ')}`).toContainText('diteruskan ke HR');

    // HR approves step 2.
    await page.goto('/hrd/cuti');
    const row = page.getByTestId('leave-row').filter({ hasText: 'Dewi Santika' }).filter({ has: page.getByRole('button', { name: 'Setujui' }) }).last();
    await expect(row).toBeVisible({ timeout: 60_000 });
    await row.getByRole('button', { name: 'Setujui' }).click();
    await expect(page.getByRole('status')).toContainText('Cuti Dewi Santika disetujui');
    if (shots) await page.screenshot({ path: `${shots}/m10-b6-cuti-api.png`, fullPage: true });

    // Back on Dewi's phone: one day less and a notification.
    await dewiP.goto('/absensi/saya');
    await expect(dewiP.getByTestId('my-leave')).toContainText(`${String(before - 1).replace('.', ',')} hari`);
    await expect(dewiP.getByTestId('notification').first()).toContainText('Cuti disetujui');
    await dewiP.context().close();
    await fitriP.context().close();
  } finally {
    await req.patch('/api/v1/hr/settings', { data: { approval: { hrStepForLeaveOverDays: settings.approval.hrStepForLeaveOverDays } }, headers: h });
  }
});
