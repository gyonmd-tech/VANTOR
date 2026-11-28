import { randomBytes } from 'node:crypto';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

// M11 spec E2E: HR prepares a cycle → checks flags → HRD manager and Finance approve from the phone →
// bank file → mark paid → the employee opens her slip with a PIN. Test accounts (Rini Kartika as
// Manajer HRD, manajer.keuangan, Dewi Santika) get fresh random passwords through the admin's reset,
// so nothing is stored. Each run pays one demo month: the latest month without a finished cycle,
// whose attendance period is locked first.
const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };
const shots = process.env.PROFILE_SHOTS;
const pw = () => `Vt-${randomBytes(12).toString('base64url')}9a`;

async function login(page: Page, username: string, password: string) {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 90_000 });
}
async function phone(browser: Browser, username: string, password: string) {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, locale: 'id-ID' });
  const p = await ctx.newPage();
  await login(p, username, password);
  return p;
}

type Emp = { id: string; name: string; userId: string | null };
/** An account for a demo employee (created once), with the given role and a fresh password. */
async function account(req: APIRequestContext, h: Record<string, string>, emp: Emp, username: string, roleCode?: string) {
  let userId = emp.userId;
  if (!userId) userId = ((await (await req.post(`/api/v1/hr/employees/${emp.id}/account`, { data: { username }, headers: h })).json()) as { userId: string }).userId;
  if (roleCode) {
    const roles = (await (await req.get('/api/v1/roles')).json()) as { id: string; code: string }[];
    const users = ((await (await req.get('/api/v1/users', { params: { pageSize: 200 } })).json()) as { data: { id: string; roles: { id?: string; code?: string }[] }[] }).data;
    const cur = users.find((u) => u.id === userId)?.roles.map((r) => roles.find((x) => x.code === r.code || x.id === r.id)?.id).filter((x): x is string => !!x) ?? [];
    const want = roles.find((r) => r.code === roleCode)!.id;
    if (!cur.includes(want)) expect((await req.patch(`/api/v1/users/${userId}`, { data: { roleIds: [...cur, want] }, headers: h })).status()).toBeLessThan(300);
  }
  const password = pw();
  expect((await req.post(`/api/v1/users/${userId}/reset-password`, { data: { password }, headers: h })).status()).toBeLessThan(300);
  const users = ((await (await req.get('/api/v1/users', { params: { pageSize: 200 } })).json()) as { data: { id: string; username: string }[] }).data;
  return { userId: userId!, username: users.find((u) => u.id === userId)!.username, password };
}

test('alur penuh: siklus → setujui dari HP → bayar → slip dengan PIN', async ({ page, browser }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(420_000);
  await page.setViewportSize({ width: 1600, height: 960 });
  await login(page, admin.username, admin.password);
  const token = (await page.context().cookies()).find((c) => /csrf/i.test(c.name))?.value ?? '';
  const h = { 'x-csrf-token': token };
  const req = page.request;

  // Accounts.
  const emps = (await (await req.get('/api/v1/hr/employees')).json()) as Emp[];
  const rini = emps.find((e) => e.name === 'Rini Kartika');
  const dewi = emps.find((e) => e.name === 'Dewi Santika');
  expect(rini && dewi, 'Rini Kartika & Dewi Santika from db:seed:hr').toBeTruthy();
  const hrd = await account(req, h, rini!, 'rini.kartika', 'MANAJER_HRD');
  const dw = await account(req, h, dewi!, 'dewi.santika');
  const finUser = ((await (await req.get('/api/v1/users', { params: { q: 'manajer.keuangan', pageSize: 50 } })).json()) as { data: { id: string; username: string }[] }).data.find((u) => u.username === 'manajer.keuangan');
  expect(finUser, 'manajer.keuangan from db:seed').toBeTruthy();
  const fin = { username: finUser!.username, password: pw() };
  expect((await req.post(`/api/v1/users/${finUser!.id}/reset-password`, { data: { password: fin.password }, headers: h })).status()).toBeLessThan(300);

  // The month: latest one without a finished monthly cycle (reuse a draft), attendance locked first.
  const runs = (await (await req.get('/api/v1/payroll/runs')).json()) as { id: string; kind: string; periodFrom: string; status: string }[];
  let month = '';
  for (let i = 1; i <= 36 && !month; i++) {
    const d = new Date(Date.UTC(2026, 10 - i, 1)).toISOString().slice(0, 7);
    const r = runs.find((x) => x.kind === 'BULANAN' && x.periodFrom.startsWith(d));
    if (!r || r.status === 'DRAF' || r.status === 'MENUNGGU_PERSETUJUAN') month = d;
  }
  expect(month).not.toBe('');
  const existing = runs.find((x) => x.kind === 'BULANAN' && x.periodFrom.startsWith(month));
  if (existing?.status === 'MENUNGGU_PERSETUJUAN') await req.post(`/api/v1/payroll/runs/${existing.id}/withdraw`, { headers: h });
  const period = (await (await req.get(`/api/v1/hr/periods/${month}`)).json()) as { closed: boolean };
  if (!period.closed) expect((await req.post(`/api/v1/hr/periods/${month}/close`, { headers: h, data: {} })).status()).toBe(200);
  let runId = existing?.id ?? '';
  if (!runId) runId = ((await (await req.post('/api/v1/payroll/runs', { data: { kind: 'BULANAN', month }, headers: h })).json()) as { id: string }).id;
  else await req.post(`/api/v1/payroll/runs/${runId}/recalculate`, { headers: h });

  // HR checks the flagged lines and submits from the cycle page.
  await page.goto(`/hrd/penggajian/${runId}`);
  await expect(page.getByTestId('run-title').filter({ visible: true })).toBeVisible();
  await expect(page.getByTestId('approver-gaps')).toHaveCount(0);
  const detail = (await (await req.get(`/api/v1/payroll/runs/${runId}`)).json()) as { lines: { employeeId: string; checks: string[]; checked: boolean }[] };
  for (const l of detail.lines.filter((x) => x.checks.length && !x.checked)) await req.post(`/api/v1/payroll/runs/${runId}/lines/${l.employeeId}/check`, { data: { checked: true }, headers: h });
  await page.reload();
  await page.getByTestId('submit-run').filter({ visible: true }).click();
  await expect(page.getByTestId('waiting-approval').filter({ visible: true })).toBeVisible();

  // Both approvers decide from their phones in the shared Approval inbox.
  for (const who of [hrd, fin]) {
    const p = await phone(browser, who.username, who.password);
    await p.goto('/approvals');
    const card = p.locator('li').filter({ hasText: `GJ-${month}` }).first();
    await expect(card).toBeVisible();
    if (shots && who === hrd) await p.screenshot({ path: `${shots}/m11-setujui-hp.png` });
    await card.getByRole('button', { name: 'Setujui', exact: true }).click();
    await expect(p.getByText(/disetujui/).first()).toBeVisible();
    await p.context().close();
  }
  await expect
    .poll(async () => ((await (await req.get(`/api/v1/payroll/runs/${runId}`)).json()) as { status: string }).status, { timeout: 60_000 })
    .toBe('DISETUJUI');

  // Finance pays: one transfer stage for everyone, bank file, mark paid.
  const f = await browser.newContext({ viewport: { width: 1600, height: 960 }, locale: 'id-ID' });
  const fp = await f.newPage();
  await login(fp, fin.username, fin.password);
  await fp.goto(`/hrd/penggajian/${runId}`);
  await fp.getByRole('tab', { name: /Pembayaran/ }).filter({ visible: true }).click();
  await fp.getByTestId('new-stage').filter({ visible: true }).click();
  await fp.getByTestId('stage-create').click();
  await expect(fp.getByTestId('stage-detail').filter({ visible: true })).toBeVisible();
  const download = fp.waitForEvent('download');
  await fp.getByTestId('download-bank').filter({ visible: true }).click();
  expect((await download).suggestedFilename()).toMatch(/^GJ-.*-bca\.csv$/);
  await fp.getByRole('checkbox', { name: 'Pilih semua yang belum dibayar' }).check();
  await fp.getByTestId('mark-paid').filter({ visible: true }).click();
  await expect(fp.getByTestId('unpaid-count').filter({ visible: true })).toContainText('0');
  if (shots) await fp.screenshot({ path: `${shots}/m11-bayar.png`, fullPage: true });
  await expect.poll(async () => ((await (await req.get(`/api/v1/payroll/runs/${runId}`)).json()) as { status: string }).status).toBe('DIBAYAR');
  await f.close();

  // Dewi opens her slip with a fresh PIN.
  await req.delete(`/api/v1/payroll/slip-pins/${dewi!.id}`, { headers: h });
  const dp = await phone(browser, dw.username, dw.password);
  await dp.goto('/absensi/slip');
  const setup = dp.getByTestId('slip-pin-setup');
  for (const d of '482915') await setup.getByRole('button', { name: d, exact: true }).click();
  for (const d of '482915') await setup.getByRole('button', { name: d, exact: true }).click();
  const pad = dp.getByTestId('slip-pin');
  await expect(pad).toBeVisible();
  for (const d of '482915') await pad.getByRole('button', { name: d, exact: true }).click();
  await expect(dp.getByTestId('slip-net')).toContainText('Rp');
  await expect(dp.getByTestId('slip-card')).toContainText('Gaji pokok');
  if (shots) await dp.screenshot({ path: `${shots}/m11-slip-terbuka.png`, fullPage: true });
  await dp.context().close();
  expect((await req.delete(`/api/v1/payroll/slip-pins/${dewi!.id}`, { headers: h })).status()).toBe(204);
});
