#!/usr/bin/env node
/**
 * The demo database `vantor_demo` (spec m8, run of the 12-month simulation): a separate database so
 * the dev database keeps its data. Reads the repo `.env` itself (nothing is printed) and derives the
 * demo URL from DATABASE_URL by swapping the database name.
 *
 *   node scripts/demo-db.mjs drop              drop vantor_demo (the demo database only)
 *   node scripts/demo-db.mjs create            create vantor_demo (owner app_rw) + analytics schema grants
 *   node scripts/demo-db.mjs run <cmd> [...]   run a command with DATABASE_URL pointing at vantor_demo
 *
 * Extra env for `run`: API_PORT=4100 (or DEMO_API_PORT) and SIMULATION_ENABLED=true.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import pg from 'pg';

const DEMO_DB = 'vantor_demo';
try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../../../.env'));
} catch {
  /* env from the shell */
}
const base = process.env.DATABASE_URL;
if (!base) {
  console.error('DATABASE_URL belum diisi di .env');
  process.exit(1);
}
const withDb = (name) => {
  const u = new URL(base);
  u.pathname = `/${name}`;
  return u.toString();
};

async function create() {
  const admin = new pg.Client({ connectionString: base });
  await admin.connect();
  const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [DEMO_DB]);
  if (!exists.rowCount) {
    await admin.query(`CREATE DATABASE ${DEMO_DB} ENCODING 'UTF8' TEMPLATE template0`);
    console.log(`Database ${DEMO_DB} dibuat.`);
  } else console.log(`Database ${DEMO_DB} sudah ada.`);
  await admin.end();

  const db = new pg.Client({ connectionString: withDb(DEMO_DB) });
  await db.connect();
  const ro = await db.query("SELECT 1 FROM pg_roles WHERE rolname = 'analytics_ro'");
  await db.query('CREATE SCHEMA IF NOT EXISTS analytics');
  if (ro.rowCount) {
    // ADR-031: dbt (analytics_ro) reads module schemas and writes the analytics schema.
    await db.query(`GRANT CONNECT ON DATABASE ${DEMO_DB} TO analytics_ro`);
    await db.query('GRANT USAGE, CREATE ON SCHEMA analytics TO analytics_ro');
    await db.query('ALTER DEFAULT PRIVILEGES GRANT USAGE ON SCHEMAS TO analytics_ro');
    await db.query('ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO analytics_ro');
  }
  await db.end();
  console.log('Selesai. Lanjutkan: node scripts/demo-db.mjs run npx prisma migrate deploy');
}

function run(args) {
  const env = { ...process.env, DATABASE_URL: withDb(DEMO_DB) };
  // .env already sets API_PORT for the dev API: the demo API always gets its own port.
  env.API_PORT = process.env.DEMO_API_PORT ?? '4100';
  env.SIMULATION_ENABLED = 'true';
  const child = spawn(args[0], args.slice(1), { stdio: 'inherit', env, shell: process.platform === 'win32' });
  child.on('exit', (code) => process.exit(code ?? 1));
}

/** Drop the demo database (only vantor_demo — never the dev or test database). */
async function drop() {
  const admin = new pg.Client({ connectionString: base });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${DEMO_DB} WITH (FORCE)`);
  await admin.end();
  console.log(`Database ${DEMO_DB} dihapus.`);
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'drop') await drop();
else if (cmd === 'create') await create();
else if (cmd === 'run' && rest.length) run(rest);
else {
  console.error('Pemakaian: node scripts/demo-db.mjs drop | create | run <perintah>');
  process.exit(1);
}
