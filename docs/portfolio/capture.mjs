#!/usr/bin/env node
/**
 * Screenshots for the portfolio case study (docs/portfolio/screenshots).
 * Needs api-demo (4100) and web-demo (3200) running. Reads login from the repo .env.
 *   node docs/portfolio/capture.mjs [route ...]
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';

const root = path.resolve(import.meta.dirname, '../..');
const require = createRequire(path.join(root, 'apps/web/package.json'));
const { chromium } = require('@playwright/test');
process.loadEnvFile(path.join(root, '.env'));

const BASE = process.env.CAPTURE_BASE ?? 'http://localhost:3200';
const OUT = path.join(import.meta.dirname, 'screenshots', 'raw');
fs.mkdirSync(OUT, { recursive: true });

const desktop = [
  '/dashboard', '/inventory', '/inventory/stock-card', '/purchasing/orders', '/accounting/reports',
  '/sales/receivables', '/distribution/trips', '/store/reports', '/analytics/sales', '/analytics/finance',
  '/analytics/stock', '/office', '/hrd', '/hrd/penggajian', '/hrd/penggajian/laporan', '/hrd/kehadiran',
  '/approvals', '/assistant', '/admin/modules',
];
const mobile = ['/absensi/saya', '/absensi/slip', '/approvals'];
const only = process.argv.slice(2);
const name = (r, suffix = '') => r.replace(/^\//, '').replace(/\//g, '_') + suffix + '.png';

const browser = await chromium.launch({ channel: 'chrome' });

async function login(ctx) {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.getByPlaceholder('mis. siti.rahma').fill(process.env.SEED_ADMIN_USERNAME);
  await page.locator('input[type=password]').fill(process.env.SEED_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000, waitUntil: 'commit' });
  return page;
}

async function shoot(page, route, file, wait = 3500) {
  await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(wait);
  await page.screenshot({ path: path.join(OUT, file) });
  console.log('ok', file);
}

const dctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const dpage = await login(dctx);
for (const r of desktop.filter((r) => !only.length || only.includes(r))) {
  await shoot(dpage, r, name(r), r === '/office' ? 9000 : 3500).catch((e) => console.log('fail', r, e.message));
}

// Pages that read "today": shot with the browser clock inside the simulated period.
const dated = ['/dashboard', '/accounting/reports', '/store/reports', '/distribution', '/analytics/store'];
const tctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await tctx.clock.setFixedTime(new Date('2026-01-22T03:00:00Z'));
const tpage = await login(tctx);
for (const r of dated.filter((r) => !only.length || only.includes(r))) {
  await shoot(tpage, r, name(r, '.jan')).catch((e) => console.log('fail', r, e.message));
}

const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const mpage = await login(mctx);
for (const r of mobile.filter((r) => !only.length || only.includes(r))) {
  await shoot(mpage, r, name(r, '.mobile')).catch((e) => console.log('fail', r, e.message));
}
await browser.close();
