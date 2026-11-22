import { expect, test, type Browser, type Page } from '@playwright/test';

// Next.js 16 keeps visited routes mounted but hidden, so query with getByRole (accessibility tree).

const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };
const demoPassword = process.env.SEED_DEMO_PASSWORD ?? '';

async function login(page: Page, username: string, password: string) {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page).toHaveURL(/\/(dashboard|start|inventory|products|purchasing|sales|distribution|store|accounting|analytics|office|admin|hrd|absensi|pos)(\/|\?|$)/);
}

/** A phone-sized browser context (375 × 812), like an approver opening a link on their phone. */
async function phone(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, locale: 'id-ID' });
  return { ctx, page: await ctx.newPage() };
}

async function decideOnPhone(browser: Browser, username: string, title: string, expectAfter: RegExp) {
  const { ctx, page } = await phone(browser);
  await login(page, username, demoPassword);
  // ADR-032: several workspaces → the picker, which links to the approval queue; otherwise the
  // phone menu (a drawer behind the menu button).
  if (/\/start$/.test(page.url())) {
    await page.getByRole('link', { name: /menunggu persetujuan Anda/ }).click();
  } else {
    await page.getByRole('button', { name: 'Buka menu' }).click();
    await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: /Approval/ }).click();
  }
  await expect(page).toHaveURL(/\/approvals/);
  const card = page.getByRole('listitem').filter({ hasText: title });
  await expect(card).toBeVisible();
  // No horizontal scrolling on a phone (spec M1a acceptance).
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await card.getByRole('button', { name: 'Setujui' }).click();
  // The card leaves "Menunggu saya" after deciding; the confirmation is shown above the list.
  await expect(page.getByRole('status').filter({ hasText: expectAfter }).first()).toBeVisible();
  await ctx.close();
}

test('uji aturan: PO Rp 60 jt disetujui 2 level dari HP', async ({ page, browser }) => {
  test.skip(!admin.password || !demoPassword, 'SEED_ADMIN_PASSWORD / SEED_DEMO_PASSWORD not set');
  const title = `E2E PO besar ${Date.now().toString(36)}`;

  await login(page, admin.username, admin.password);
  // The sidebar shows the active workspace only (ADR-032) and the admin may have left another one
  // open last time: open the Administrasi workspace, then its sidebar group.
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Administrasi', exact: true }).click();
  await page.getByRole('group', { name: 'Administrasi' }).getByRole('link', { name: 'Aturan approval' }).click();
  await page.getByRole('button', { name: 'Uji aturan' }).click();
  const dialog = page.getByRole('dialog', { name: 'Uji aturan approval' });
  await dialog.getByRole('textbox', { name: 'Keterangan' }).fill(title);
  await dialog.getByRole('textbox', { name: 'Nilai (Rp)' }).fill('60000000');
  await dialog.getByRole('button', { name: 'Kirim permintaan uji' }).click();
  await expect(dialog.getByRole('status')).toContainText('2 level persetujuan');

  await decideOnPhone(browser, 'manajer.ops', title, /Lanjut ke level 2/);
  await decideOnPhone(browser, 'direktur', title, /Dokumen selesai diproses/);

  await page.goto('/approvals?box=requested');
  const mine = page.getByRole('listitem').filter({ hasText: title });
  await expect(mine.getByText('Disetujui')).toBeVisible();
});

test('admin membuat cabang lewat UI; kepala gudang hanya melihat seksi Organisasi', async ({ page, browser }) => {
  test.skip(!admin.password || !demoPassword, 'SEED_ADMIN_PASSWORD / SEED_DEMO_PASSWORD not set');
  const code = `E${Date.now().toString(36).toUpperCase().slice(-6)}`;

  await login(page, admin.username, admin.password);
  await page.goto('/admin/organization');
  await page.getByRole('button', { name: '+ Tambah cabang' }).click();
  const dialog = page.getByRole('dialog', { name: 'Tambah cabang' });
  await dialog.getByRole('textbox', { name: 'Kode' }).fill(code);
  await dialog.getByRole('textbox', { name: 'Nama' }).fill('Toko Uji E2E');
  await dialog.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByRole('heading', { name: 'Toko Uji E2E' }).first()).toBeVisible();

  // Kepala gudang only has core.branch.view in the admin area: the nav shows Organisasi only.
  const { ctx, page: p2 } = await phone(browser);
  await login(p2, 'kepala.gudang', demoPassword);
  await p2.goto('/admin/organization');
  await p2.getByRole('button', { name: 'Buka menu' }).click();
  const nav = p2.getByRole('dialog', { name: 'Menu' }).getByRole('group', { name: 'Administrasi' });
  await expect(nav.getByRole('link', { name: 'Organisasi' })).toBeVisible();
  for (const hidden of ['Pengguna', 'Peran & izin', 'Pengaturan', 'Aturan approval', 'Analitik sistem']) {
    await expect(nav.getByRole('link', { name: hidden })).toHaveCount(0);
  }
  await expect(p2.getByRole('button', { name: '+ Tambah cabang' })).toHaveCount(0);
  await ctx.close();
});
