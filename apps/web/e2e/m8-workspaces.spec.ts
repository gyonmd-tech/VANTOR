import { expect, test, type Page } from '@playwright/test';

// M8 (ADR-032): after signing in, people with several workspaces choose one; the menu follows it;
// with "open the last one" the next sign-in goes straight there; a single-workspace account skips the picker.
const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };
const demoPassword = process.env.SEED_DEMO_PASSWORD ?? '';
const shots = process.env.PROFILE_SHOTS;
const RUN = Date.now().toString(36).toUpperCase().slice(-5);

async function signIn(page: Page, username: string, password: string) {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
}
async function call(page: Page, method: 'GET' | 'POST' | 'PUT', url: string, data?: object) {
  const csrf = (await page.context().cookies()).find((c) => c.name === 'csrf')?.value ?? '';
  const res = await page.request.fetch(`/api/v1${url}`, { method, headers: { 'x-csrf-token': csrf }, data });
  return { ok: res.ok(), body: (await res.json().catch(() => null)) as unknown };
}

test('ruang kerja: pilih → menu mengikuti → masuk lagi langsung ke yang terakhir; satu ruang kerja tanpa halaman pilih', async ({ browser }) => {
  test.skip(!admin.password || !demoPassword, 'SEED_ADMIN_PASSWORD / SEED_DEMO_PASSWORD not set');
  test.setTimeout(240_000);

  // A fresh operations manager (several workspaces) and a fresh cashier (one workspace).
  const adm = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'id-ID' });
  const ap = await adm.newPage();
  await signIn(ap, admin.username, admin.password);
  await expect(ap).not.toHaveURL(/\/login/, { timeout: 90_000 });
  const roles = (await call(ap, 'GET', '/roles')).body as { id: string; code: string }[];
  const branches = (await call(ap, 'GET', '/branches')).body as { id: string; code: string }[];
  const mk = async (username: string, role: string) => {
    const r = await call(ap, 'POST', '/users', { username, fullName: `Uji ${username}`, password: demoPassword, roleIds: [roles.find((x) => x.code === role)!.id], branchIds: branches.map((b) => b.id) });
    expect(r.ok, JSON.stringify(r.body)).toBe(true);
  };
  const ops = `ops.ws${RUN.toLowerCase()}`;
  const cashier = `kasir.ws${RUN.toLowerCase()}`;
  await mk(ops, 'OPS_MANAGER');
  await mk(cashier, 'CASHIER');
  await adm.close();

  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'id-ID' });
  const page = await ctx.newPage();
  await signIn(page, ops, demoPassword);
  await expect(page).toHaveURL(/\/start$/, { timeout: 90_000 });
  await expect(page.getByRole('heading', { name: /Mau kerja di mana/ })).toBeVisible();
  await expect(page.getByTestId('workspace-gudang')).toBeVisible();
  await expect(page.getByTestId('workspace-purchasing')).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/workspace-picker.png`, fullPage: true });

  // Choose Purchasing: its home opens and the menu shows only its modules.
  await page.getByTestId('workspace-purchasing').click();
  await expect(page).toHaveURL(/\/purchasing\/orders/);
  await expect(page.getByTestId('workspace-switch')).toContainText('Purchasing');
  const nav = page.getByRole('navigation').first();
  await expect(nav.getByText('Purchasing', { exact: true })).toBeVisible();
  await expect(nav.getByText('Inventory', { exact: true })).toHaveCount(0);
  // Opening a page of another workspace makes it active.
  await page.goto('/inventory/transfers');
  await expect(page.getByTestId('workspace-switch')).toContainText('Gudang');

  // Sign out and in again: straight to the last workspace.
  await page.getByRole('button', { name: 'Keluar', exact: true }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await signIn(page, ops, demoPassword);
  await expect(page).toHaveURL(/\/inventory/, { timeout: 90_000 });

  // A cashier-only account goes straight to the register.
  const c2 = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'id-ID' });
  const p2 = await c2.newPage();
  await signIn(p2, cashier, demoPassword);
  await expect(p2).toHaveURL(/\/pos/, { timeout: 90_000 });
  await c2.close();
  await ctx.close();
});
