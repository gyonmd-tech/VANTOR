#!/usr/bin/env node
/** Renders cover.html (4:5) and copies the chosen raw screenshots to screenshots/ with final names. */
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const dir = import.meta.dirname;
const require = createRequire(path.resolve(dir, '../../apps/web/package.json'));
const { chromium } = require('@playwright/test');
const raw = path.join(dir, 'screenshots', 'raw');
const out = path.join(dir, 'screenshots');

const pick = {
  '01-office-3d.png': 'office.png',
  '02-analytics-store.png': 'analytics_store.jan.png',
  '03-accounting.png': 'accounting_reports.jan.png',
  '04-inventory.png': 'inventory.png',
  '05-hrd.png': 'hrd.png',
  '06-attendance.png': 'hrd_kehadiran.png',
  '07-store-report.png': 'store_reports.jan.png',
  '08-delivery-trips.png': 'distribution_trips.png',
  '09-purchase-orders.png': 'purchasing_orders.png',
  '10-receivables.png': 'sales_receivables.png',
  '11-analytics-finance.png': 'analytics_finance.png',
  '12-modules.png': 'admin_modules.png',
  '13-employee-mobile.png': 'absensi_saya.mobile.png',
};
for (const [to, from] of Object.entries(pick)) fs.copyFileSync(path.join(raw, from), path.join(out, to));

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 2 });
await page.goto(pathToFileURL(path.join(dir, 'cover.html')).href, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: path.join(out, '00-cover-4x5.png') });
await browser.close();
console.log('done', Object.keys(pick).length + 1, 'images');
