import { execSync } from 'node:child_process';
import path from 'node:path';

/**
 * Integration tests run against a real PostgreSQL database (`sinergi_test`), never a mock
 * (docs/foundation/09 §1). Pending migrations are applied once per run with `migrate deploy`, which
 * never drops data. Tests do not rely on an empty database: every run uses unique codes, so no
 * destructive reset is needed (and AI agents/CI never run one).
 */
export default function setup(): void {
  try {
    process.loadEnvFile(path.resolve(import.meta.dirname, '../../../.env'));
  } catch {
    /* CI provides env */
  }
  const url = process.env.DATABASE_URL_TEST;
  if (!url) throw new Error('DATABASE_URL_TEST is not set (see .env.example)');
  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'inherit',
  });
}
