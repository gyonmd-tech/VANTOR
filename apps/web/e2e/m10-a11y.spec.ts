import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// M10 F9: automated accessibility pass (axe-core, already in the workspace as a transitive
// dependency) over every HRD, Absensi and Modul page — serious and critical issues fail the test.
const admin = { username: process.env.SEED_ADMIN_USERNAME ?? 'admin', password: process.env.SEED_ADMIN_PASSWORD ?? '' };

function axePath(): string | null {
  const store = join(__dirname, '..', '..', '..', 'node_modules', '.pnpm');
  if (!existsSync(store)) return null;
  const dir = readdirSync(store).find((d) => /^axe-core@/.test(d));
  const file = dir ? join(store, dir, 'node_modules', 'axe-core', 'axe.min.js') : null;
  return file && existsSync(file) ? file : null;
}

async function login(page: Page) {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Username').fill(admin.username);
  await page.getByLabel('Kata sandi', { exact: true }).fill(admin.password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 90_000 });
}

const PAGES: [string, number][] = [
  ['/hrd', 1440],
  ['/hrd/karyawan', 1440],
  ['/hrd/karyawan/baru', 1440],
  ['/hrd/organisasi', 1440],
  ['/hrd/jadwal', 1440],
  ['/hrd/kehadiran', 1440],
  ['/hrd/rekap', 1440],
  ['/hrd/cuti', 1440],
  ['/hrd/pengaturan', 1440],
  ['/hrd/log-akses', 1440],
  ['/hrd/mulai', 1440],
  ['/absensi', 390],
  ['/absensi/jadwal', 390],
  ['/absensi/riwayat', 390],
  ['/absensi/ajukan', 390],
  ['/absensi/saya', 390],
  ['/absensi/tim', 390],
  ['/hrd/penggajian', 1440],
  ['/hrd/penggajian/profil', 1440],
  ['/hrd/penggajian/struktur', 1440],
  ['/hrd/penggajian/pinjaman', 1440],
  ['/hrd/penggajian/laporan', 1440],
  ['/hrd/penggajian/laporan?tab=pph21', 1440],
  ['/hrd/penggajian/laporan?tab=a1', 1440],
  ['/hrd/penggajian/struktur?tab=pemotong', 1440],
  ['/absensi/slip', 390],
  ['/admin/modules', 1440],
];

test('aksesibilitas halaman HRD, Absensi, dan Modul (axe: serius & kritis)', async ({ page }) => {
  const axe = axePath();
  test.skip(!admin.password || !axe, 'SEED_ADMIN_PASSWORD not set or axe-core not found');
  test.setTimeout(900_000);
  await login(page);
  const report: string[] = [];
  for (const [path, width] of PAGES) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('main')).not.toContainText('Memuat…', { timeout: 60_000 });
    await page.addScriptTag({ path: axe! });
    const violations = await page.evaluate(async () => {
      const r = await (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; impact: string; help: string; nodes: { target: string[] }[] }[] }> } }).axe.run(document.querySelector('main'), { resultTypes: ['violations'] });
      return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.impact} ${v.id}: ${v.help} → ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
    });
    for (const v of violations) report.push(`${path}  ${v}`);
  }
  expect(report, report.join('\n')).toEqual([]);
});
