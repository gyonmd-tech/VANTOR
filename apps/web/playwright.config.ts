import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

try {
  process.loadEnvFile(path.resolve(process.cwd(), '../../.env')); // run from apps/web
} catch {
  /* CI env */
}

/**
 * E2E against the real stack: API (port 4000) + web (port 3000) + PostgreSQL.
 * Locally: `pnpm db:migrate && pnpm db:seed`, then `pnpm test:e2e` starts both servers if not running.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  // The dev server compiles a route on first visit (can take >10 s), so allow generous waits.
  expect: { timeout: 30_000 },
  // One worker: every test shares the same Next dev server, which compiles routes on first visit;
  // parallel workers made it slow enough to time out navigations (found when M2 added a 4th file).
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000', trace: 'retain-on-failure', locale: 'id-ID' },
  // Locally use the installed Google Chrome (no browser download); CI uses Playwright's Chromium.
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...(process.env.CI ? {} : { channel: 'chrome' }) } },
  ],
  // E2E_BASE_URL = an already running production build (e.g. the offline reload check, M7b).
  webServer: process.env.E2E_BASE_URL ? undefined : [
    {
      command: 'pnpm --filter @vantor/api start',
      url: 'http://localhost:4000/api/v1/health',
      reuseExistingServer: !process.env.CI,
      cwd: '../..',
      timeout: 180_000,
    },
    {
      command: 'pnpm --filter @vantor/web dev',
      url: 'http://localhost:3000/login',
      reuseExistingServer: !process.env.CI,
      cwd: '../..',
      timeout: 180_000,
    },
  ],
});
