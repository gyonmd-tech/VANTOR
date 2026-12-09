import { randomBytes } from 'node:crypto';
import { expect, request as pwRequest, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

// v0.12.2 E2E: Dewi asks for a kasbon on her phone → her supervisor (Fitri) approves in Tim saya → HR
// (Rini, Manajer HRD) approves on Penggajian › Kasbon & pinjaman → Finance approves in the Approval inbox →
// Finance disburses (bank file) and marks it paid → Dewi sees it running on Gaji → Finance records the
// repayment so the next run starts clean. Test accounts get fresh random passwords via the admin's reset;
// manajer.keuangan signs in with SEED_DEMO_PASSWORD. The kasbon quota is lifted for the run and restored.
const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };
const demoPassword = process.env.SEED_DEMO_PASSWORD ?? '';
const shots = process.env.PROFILE_SHOTS;

async function login(page: Page, username: string, password: string) {
  await page.addInitScript(() => window.localStorage.setItem('vantor.hr.data', 'api')); // HR pages on the API, not sample data
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 90_000 });
}
async function as(browser: Browser, username: string, password: string, phone = false) {
  const ctx = await browser.newContext({ viewport: phone ? { width: 420, height: 900 } : { width: 1600, height: 960 }, locale: 'id-ID' });
  const p = await ctx.newPage();
  await login(p, username, password);
  return p;
}
type Emp = { id: string; name: string; userId: string | null; supervisorId: string | null };
async function fresh(req: APIRequestContext, h: Record<string, string>, emp: Emp, username: string, roleCode?: string) {
  let userId = emp.userId;
  if (!userId) userId = ((await (await req.post(`/api/v1/hr/employees/${emp.id}/account`, { data: { username }, headers: h })).json()) as { userId: string }).userId;
  const users = ((await (await req.get('/api/v1/users', { params: { pageSize: 200 } })).json()) as { data: { id: string; username: string; roles: { id: string; code: string }[] }[] }).data;
  const u = users.find((x) => x.id === userId)!;
  if (roleCode && !u.roles.some((r) => r.code === roleCode)) {
    const roles = (await (await req.get('/api/v1/roles')).json()) as { id: string; code: string }[];
    expect((await req.patch(`/api/v1/users/${userId}`, { data: { roleIds: [...u.roles.map((r) => r.id), roles.find((r) => r.code === roleCode)!.id] }, headers: h })).status()).toBeLessThan(300);
  }
  const password = `Vt-${randomBytes(12).toString('base64url')}9a`;
  expect((await req.post(`/api/v1/users/${userId}/reset-password`, { data: { password }, headers: h })).status()).toBeLessThan(300);
  return { username: u.username, password };
}

test('kasbon: HP → atasan → HR → Keuangan → cair → berjalan', async ({ page, browser }) => {
  test.skip(!admin.password || !demoPassword, 'SEED_ADMIN_PASSWORD / SEED_DEMO_PASSWORD not set');
  test.setTimeout(420_000);
  await login(page, admin.username, admin.password);
  const h = { 'x-csrf-token': (await page.context().cookies()).find((c) => /csrf/i.test(c.name))?.value ?? '' };
  const req = page.request;
  const emps = (await (await req.get('/api/v1/hr/employees')).json()) as Emp[];
  const dewi = emps.find((e) => e.name === 'Dewi Santika')!;
  const lead = emps.find((e) => e.id === dewi.supervisorId)!;
  const rini = emps.find((e) => e.name === 'Rini Kartika')!;
  expect(dewi && lead && rini, 'demo employees from db:seed:hr').toBeTruthy();
  const dw = await fresh(req, h, dewi, 'dewi.santika');
  const ld = await fresh(req, h, lead, lead.name.toLowerCase().replace(/[^a-z]+/g, '.'));
  const hr = await fresh(req, h, rini, 'rini.kartika', 'MANAJER_HRD');
  const fin = { username: 'manajer.keuangan', password: demoPassword };

  // Lift the yearly kasbon quota for this run (restored at the end); clear an earlier unfinished kasbon.
  const before = (await (await req.get('/api/v1/payroll/settings')).json()) as { loans: { kasbonPerYear: number } };
  expect((await req.put('/api/v1/payroll/settings', { data: { ...before, loans: { ...before.loans, kasbonPerYear: 99 } }, headers: h })).status()).toBe(200);
  try {
    // An unfinished kasbon from an earlier run would block a new one: withdraw it, or pay it off.
    const dr = await pwRequest.newContext({ baseURL: test.info().project.use.baseURL });
    const lr = await dr.post('/api/v1/auth/login', { data: { username: dw.username, password: dw.password } });
    const dh = { 'x-csrf-token': ((await lr.json()) as { csrfToken: string }).csrfToken };
    const mine = (await (await dr.get('/api/v1/absensi/requests')).json()) as { id: string; kind: string; status: string }[];
    for (const q of mine.filter((x) => x.kind === 'PINJAMAN' && x.status === 'MENUNGGU')) await dr.post(`/api/v1/absensi/requests/${q.id}/cancel`, { headers: dh });
    const cash = ((await (await req.get('/api/v1/payroll/cash-accounts')).json()) as { id: string; kind: string }[]).find((a) => a.kind === 'CASH')!.id;
    const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
    for (const l of ((await (await dr.get('/api/v1/absensi/loans')).json()) as { loans: { id: string; kind: string; status: string; outstanding: string | null }[] }).loans.filter((x) => x.kind === 'KASBON')) {
      if (l.status === 'DISETUJUI') {
        const d = (await (await req.post('/api/v1/payroll/loans/disbursements', { data: { loanIds: [l.id], date: today, cashAccountId: cash, method: 'TUNAI' }, headers: h })).json()) as { id: string };
        await req.post(`/api/v1/payroll/loans/disbursements/${d.id}/mark`, { data: { loanIds: [l.id], status: 'CAIR' }, headers: h });
      }
      if (l.status === 'DISETUJUI' || l.status === 'BERJALAN') {
        const now = ((await (await dr.get('/api/v1/absensi/loans')).json()) as { loans: { id: string; outstanding: string | null }[] }).loans.find((x) => x.id === l.id)!;
        await req.post(`/api/v1/payroll/loans/${l.id}/prepay`, { data: { amount: String(Math.round(Number(now.outstanding))), date: today, cashAccountId: cash }, headers: h });
      }
      if (l.status === 'MENUNGGU_KEUANGAN') {
        const ap = (await (await req.get('/api/v1/approvals', { params: { box: 'all', status: 'PENDING', pageSize: 100 } })).json()) as { data: { id: string; docId: string }[] };
        const r = ap.data.find((x) => x.docId === l.id);
        if (r) await req.post(`/api/v1/approvals/${r.id}/cancel`, { headers: h });
      }
    }
    await dr.dispose();

    // 1) Dewi asks on her phone.
    const me = await as(browser, dw.username, dw.password, true);
    await me.goto('/absensi/ajukan');
    await me.getByRole('radio', { name: 'Kasbon' }).click();
    const form = me.getByTestId('loan-form');
    await expect(form).toContainText('Maksimal');
    await form.getByTestId('loan-amount').fill('500000');
    await expect(form.getByTestId('loan-estimate')).toContainText('500.000');
    await form.getByTestId('loan-reason').fill('Biaya sekolah anak');
    await expect(form.getByTestId('loan-submit')).toBeEnabled();
    await form.getByTestId('loan-submit').click();
    await expect(me.getByTestId('loan-sent')).toBeVisible();
    if (shots) await me.screenshot({ path: `${shots}/m11-kasbon-hp.png` });

    // 2) Supervisor in Tim saya.
    const lp = await as(browser, ld.username, ld.password, true);
    await lp.goto('/absensi/tim');
    const card = lp.locator('li, article, section').filter({ hasText: 'Kasbon Rp 500.000' }).last();
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: /Setujui/ }).first().click();
    await expect(lp.getByText(/disetujui/i).first()).toBeVisible();
    await lp.context().close();

    // 3) HR on Penggajian › Kasbon & pinjaman.
    const hp = await as(browser, hr.username, hr.password);
    await hp.goto('/hrd/penggajian/pinjaman');
    const row = hp.getByTestId('loan-hr-queue').locator('li').filter({ hasText: 'Dewi Santika' }).first();
    await expect(row).toBeVisible();
    await row.getByTestId('loan-hr-approve').click();
    await expect(row).toHaveCount(0);
    await hp.context().close();

    // 4) Finance approves in the Approval inbox, then disburses and marks it paid.
    const fp = await as(browser, fin.username, fin.password);
    await fp.goto('/approvals');
    const ap = fp.locator('li').filter({ hasText: 'Kasbon Dewi Santika' }).first();
    await expect(ap).toBeVisible();
    await ap.getByRole('button', { name: 'Setujui', exact: true }).click();
    await expect(fp.getByText(/disetujui/).first()).toBeVisible();
    await fp.goto('/hrd/penggajian/pinjaman');
    await fp.getByRole('tab', { name: /Siap dicairkan/ }).click();
    await fp.getByRole('checkbox', { name: 'Pilih Dewi Santika' }).first().check();
    await fp.getByTestId('loan-disburse').click();
    await fp.getByTestId('loan-disburse-create').click();
    const batch = fp.getByTestId('loan-batch').filter({ hasText: 'Dewi Santika' }).first();
    await expect(batch).toBeVisible();
    const download = fp.waitForEvent('download');
    await batch.getByTestId('loan-download').click();
    expect((await download).suggestedFilename()).toMatch(/^CAIR-.*\.csv$/);
    await batch.getByTestId('loan-mark-cair').click();
    await fp.getByRole('tab', { name: /Berjalan/ }).click();
    await expect(fp.getByTestId('loan-row').filter({ hasText: 'Dewi Santika' }).first()).toBeVisible();
    if (shots) await fp.screenshot({ path: `${shots}/m11-kasbon-hrd.png`, fullPage: true });

    // 5) Dewi sees it running on Gaji.
    await me.goto('/absensi/slip');
    await expect(me.getByTestId('my-loans')).toContainText('Kasbon');
    await expect(me.getByTestId('my-loans')).toContainText('500.000');
    await me.context().close();

    // 6) Finance records the repayment so the next run starts clean.
    await fp.getByTestId('loan-row').filter({ hasText: 'Dewi Santika' }).first().click();
    await fp.getByTestId('loan-prepay-amount').fill('500000');
    await fp.getByTestId('loan-prepay').click();
    await fp.getByRole('tab', { name: /Selesai/ }).click();
    await expect(fp.getByTestId('loan-row').filter({ hasText: 'Dewi Santika' }).first()).toContainText('Lunas');
    await fp.context().close();
  } finally {
    await req.put('/api/v1/payroll/settings', { data: before, headers: h });
  }
});
