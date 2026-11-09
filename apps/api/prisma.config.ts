import path from 'node:path';
import { defineConfig } from 'prisma/config';

// Load the monorepo root .env (Node 22 built-in; no dotenv needed).
try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../../.env'));
} catch {
  /* env provided by the shell / CI */
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env['DATABASE_URL'],
  },
});
