import { expect, test, type Page } from '@playwright/test';

// M10 F2 (ADR-039): HRD › Karyawan on sample data — list, views, side panel, masking per role with a
// logged "open", bulk bar; new-employee wizard with validation, draft that survives a reload, re-hire
// warning and saving into the list.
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

async function pick(page: Page, label: string, option: string | RegExp) {
  await page.getByLabel(label, { exact: true }).click();
  await page.getByRole('option', { name: option }).first().click();
}

test('daftar karyawan: tampilan, panel kanan, penyamaran per peran, aksi massal', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 960 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  await page.goto('/hrd/karyawan');
  await expect(page.getByText(/^128 karyawan · menampilkan 1–25$/)).toBeVisible();

  // Saved view narrows the list; search finds one person; the panel opens on click.
  await page.getByRole('tab', { name: /Kontrak habis ≤ 30 hari/ }).click();
  await expect(page.getByTestId('employee-row').first()).toBeVisible();
  const soonCount = await page.getByTestId('employee-row').count();
  expect(soonCount).toBeGreaterThan(0);
  expect(soonCount).toBeLessThan(25);
  await page.getByRole('tab', { name: /^Semua/ }).click();
  await page.getByLabel('Cari karyawan').fill('Dewi Santika');
  await expect(page.getByTestId('employee-row')).toHaveCount(1);
  await page.getByTestId('employee-row').click();
  const panel = page.getByRole('complementary', { name: 'Data karyawan' });
  await expect(panel.getByTestId('panel-name')).toHaveText('Dewi Santika');
  await expect(panel).toContainText('3174012345670012');
  await expect(panel).toContainText('PKWT ke-2');
  if (shots) await page.screenshot({ path: `${shots}/m10-f2-karyawan.png` });

  // As Staf HRD: NIK masked, opening it needs a reason; bank account stays locked.
  await page.getByRole('tab', { name: 'Staf HRD' }).click();
  await expect(panel).toContainText('3174 •••• •••• 0012');
  await expect(panel).toContainText('hanya Manajer HRD');
  await panel.getByRole('button', { name: 'Buka' }).first().click();
  await panel.getByLabel('Alasan membuka').fill('cek BPJS');
  await panel.getByRole('button', { name: 'Buka' }).last().click();
  await expect(panel).toContainText('3174012345670012');
  await page.getByRole('tab', { name: 'Manajer HRD' }).click();

  // Other tabs render.
  for (const t of ['Data diri', 'Pekerjaan', 'Kontrak & dokumen', 'Kehadiran', 'Riwayat']) {
    await panel.getByRole('tab', { name: t }).click();
    await expect(panel.getByRole('tab', { name: t })).toHaveAttribute('aria-selected', 'true');
  }
  await expect(panel).toContainText('Jatah tahunan');
  await panel.getByRole('button', { name: 'Tutup panel' }).click();
  await expect(panel).toHaveCount(0);

  // Bulk selection.
  await page.getByLabel('Cari karyawan').fill('');
  await page.getByRole('checkbox', { name: /^Pilih (?!semua)/ }).nth(0).check();
  await page.getByRole('checkbox', { name: /^Pilih (?!semua)/ }).nth(1).check();
  await expect(page.getByTestId('bulk-bar')).toContainText('2 dipilih');
  expect(errors).toEqual([]);
});

test('karyawan baru: validasi, draf bertahan, peringatan rekrut ulang, simpan masuk daftar', async ({ page }) => {
  test.skip(!admin.password, 'SEED_ADMIN_PASSWORD not set');
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1600, height: 960 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  await page.goto('/hrd/karyawan/baru');
  await page.evaluate(() => localStorage.removeItem('vantor.hr.employee-draft'));
  await page.reload();

  // Step 1 refuses to continue while required fields are empty.
  await page.getByRole('button', { name: /Lanjut: Pekerjaan/ }).click();
  await expect(page.getByText('Isi nama lengkap')).toBeVisible();
  await expect(page.getByText('NIK KTP harus 16 angka')).toBeVisible();

  await page.getByLabel('Nama lengkap (sesuai KTP)').fill('Andini Putri');
  await page.getByRole('radio', { name: 'Perempuan' }).click();
  await page.getByLabel('Tanggal lahir').click();
  await page.getByRole('button', { name: 'Hari ini' }).click();
  await page.getByLabel('No. HP (WhatsApp)').fill('081298765432');
  await page.getByLabel('NIK KTP').fill('3275016508990003');
  await expect(page.getByTestId('rehire')).toContainText('Mungkin pernah kerja di sini');
  await expect(page.getByTestId('preview-name')).toHaveText('Andini Putri');
  await expect(page.getByTestId('draft-saved')).toBeVisible();

  // The draft survives a reload.
  await page.reload();
  await expect(page.getByTestId('preview-name')).toHaveText('Andini Putri');
  await page.getByRole('navigation', { name: 'Langkah' }).getByRole('button', { name: /^Data diri/ }).click();
  await expect(page.getByLabel('Nama lengkap (sesuai KTP)')).toHaveValue('Andini Putri');
  await page.getByRole('button', { name: /Lanjut: Pekerjaan/ }).click();

  // Step 2: placement and employment type fields follow the choice.
  await pick(page, 'Departemen', 'Toko');
  await pick(page, 'Jabatan', /^Kasir/);
  await pick(page, 'Cabang', /TK-BKS/);
  await page.getByLabel('Tanggal masuk').click();
  await page.getByRole('button', { name: 'Hari ini' }).click();
  await expect(page.getByTestId('employment-fields')).toContainText('Total PKWT paling lama 5 tahun');
  await page.getByRole('radio', { name: /Tetap/ }).click();
  await expect(page.getByTestId('employment-fields')).toContainText('Masa percobaan');
  await page.getByRole('radio', { name: /Kontrak/ }).click();
  if (shots) await page.screenshot({ path: `${shots}/m10-f2-baru.png` });

  // Jump to the last step and save.
  await page.getByRole('navigation', { name: 'Langkah' }).getByRole('button', { name: /^Akun & akses/ }).click();
  await page.getByRole('button', { name: 'Simpan karyawan' }).click();
  await expect(page).toHaveURL(/\/hrd\/karyawan\?buka=/);
  await expect(page.getByRole('complementary', { name: 'Data karyawan' }).getByTestId('panel-name')).toHaveText('Andini Putri');
  await expect(page.getByText(/^129 karyawan/)).toBeVisible();
  expect(errors).toEqual([]);
});
