import { expect, test, type Page } from '@playwright/test';

// Own profile page (design 08/09). Uses a seeded demo user; restores their look at the end.
const demoPassword = process.env.SEED_DEMO_PASSWORD ?? '';
const shots = process.env.PROFILE_SHOTS; // optional folder for review screenshots

async function login(page: Page, username: string, password: string) {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page).toHaveURL(/\/(dashboard|start|inventory|products|purchasing|sales|distribution|store|accounting|analytics|office|admin|hrd|absensi|pos)(\/|\?|$)/);
}

async function put(page: Page, url: string, data: object) {
  const csrf = (await page.context().cookies()).find((c) => c.name === 'csrf')?.value ?? '';
  return page.request.fetch(`/api/v1${url}`, { method: 'PUT', headers: { 'x-csrf-token': csrf }, data });
}

test('profile: identity hero, tabs, appearance and profile edits', async ({ page }) => {
  test.skip(!demoPassword, 'SEED_DEMO_PASSWORD not set');
  await login(page, 'kepala.gudang', demoPassword);
  const before = (await (await page.request.get('/api/v1/me/profile')).json()) as { card: { motif: string; color: string }; motto: string | null; skills: string[]; phone: string | null };

  // Sidebar card links to the profile
  await page.getByRole('link', { name: 'Profil saya', exact: true }).click();
  await expect(page).toHaveURL(/\/account/);
  const hero = page.getByRole('region', { name: 'Kartu profil' });
  await expect(hero.getByRole('heading', { level: 2 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Bulan ini' }).getByText('Approval diputuskan')).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/profile-desktop.png`, fullPage: true });

  // Appearance: pick Titik × Bata, save
  await page.getByRole('button', { name: 'Ubah tampilan' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button', { name: /Titik/ }).click();
  await dlg.getByRole('button', { name: 'Bata' }).click();
  if (shots) await page.screenshot({ path: `${shots}/profile-look.png` });
  await dlg.getByRole('button', { name: 'Simpan tampilan' }).click();
  await expect(page.getByText('Tampilan profil disimpan.')).toBeVisible();
  const after = (await (await page.request.get('/api/v1/me/profile')).json()) as { card: { motif: string; color: string } };
  expect(after.card).toMatchObject({ motif: 'TITIK', color: 'BATA' });

  // Profile: motto
  await page.getByRole('button', { name: 'Edit profil' }).click();
  await page.getByRole('dialog').getByLabel('Motto / tentang saya').fill('Stok rapi, kirim tepat waktu');
  await page.getByRole('dialog').getByRole('button', { name: 'Simpan profil' }).click();
  await expect(hero.getByText('“Stok rapi, kirim tepat waktu”')).toBeVisible();

  // Tabs
  await page.getByRole('tab', { name: 'Keamanan' }).click();
  await expect(page.getByRole('heading', { name: 'Perangkat aktif' })).toBeVisible();
  await expect(page.getByText(/· perangkat ini$/)).toBeVisible();
  await page.getByRole('tab', { name: 'Akses & cabang' }).click();
  await expect(page.getByText(/izin\. Peran & cabang diatur Admin IT/)).toBeVisible();

  if (shots) {
    await page.getByRole('tab', { name: 'Ringkasan' }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${shots}/profile-mobile.png`, fullPage: true });
  }

  // Restore the seeded look
  expect((await put(page, '/me/appearance', before.card)).ok()).toBe(true);
  expect((await put(page, '/me/profile', { motto: before.motto ?? '', skills: before.skills, phone: before.phone ?? '', workStatus: 'ON_DUTY', statusUntil: '' })).ok()).toBe(true);
});
