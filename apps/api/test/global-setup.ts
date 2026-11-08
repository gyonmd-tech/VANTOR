import { execSync } from 'node:child_process';
import path from 'node:path';

/**
 * Integration tests run against a real PostgreSQL database (`sinergi_test`), never a mock
 * (docs/foundation/09 §1). The schema is reset and migrated once per run.
 */
export default function setup(): void {
  try {
    process.loadEnvFile(path.resolve(import.meta.dirname, '../../../.env'));
  } catch {
    /* CI provides env */
  }
  const url = process.env.DATABASE_URL_TEST;
  if (!url) throw new Error('DATABASE_URL_TEST is not set (see .env.example)');
  execSync('npx prisma migrate reset --force', {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, DATABASE_URL: url, PRISMA_SKIP_SEED: '1' },
    stdio: 'inherit',
  });
}
