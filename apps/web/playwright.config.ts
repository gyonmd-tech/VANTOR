import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../../.env'));
} catch {
  /* CI env */
}

/**
 * E2E against the real stack: API (port 4000) + web (port 3000) + PostgreSQL.
 * Locally: `pnpm db:migrate && pnpm db:seed`, then `pnpm test:e2e` starts both servers if not running.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://localhost:3000', trace: 'retain-on-failure', locale: 'id-ID' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'pnpm --filter @sinergi/api start',
      url: 'http://localhost:4000/api/v1/health',
      reuseExistingServer: !process.env.CI,
      cwd: '../..',
      timeout: 120_000,
    },
    {
      command: 'pnpm --filter @sinergi/web dev',
      url: 'http://localhost:3000/login',
      reuseExistingServer: !process.env.CI,
      cwd: '../..',
      timeout: 180_000,
    },
  ],
});
