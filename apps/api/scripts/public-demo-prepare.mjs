#!/usr/bin/env node
/**
 * Copies the local demo database (vantor_demo) to the public demo database (Neon) and makes it safe
 * to share (docs/portfolio/demo-online.md):
 *   - HR demo data is regenerated around the demo day (DEMO_TODAY, default 2026-01-23)
 *   - every demo account gets the public password PUBLIC_DEMO_PASSWORD; `admin` and `simulator` are disabled
 *   - the Simulator role is removed from everyone; `direktur` also gets Manajer HRD (HRD & penggajian)
 *   - sessions, AI provider settings and AI conversations are cleared
 *
 *   node scripts/public-demo-prepare.mjs dump      write vantor_demo to infra/public-demo/vantor_demo.dump
 *   node scripts/public-demo-prepare.mjs restore   restore that file into PUBLIC_DEMO_DATABASE_URL, then sanitize
 *   node scripts/public-demo-prepare.mjs sanitize  sanitize only
 *
 * Reads the repo .env: DATABASE_URL (local), PUBLIC_DEMO_DATABASE_URL (Neon, the seed branch),
 * PUBLIC_DEMO_PASSWORD. Nothing secret is printed. PG_BIN may point at the PostgreSQL bin folder.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { hash } from '@node-rs/argon2';
import pg from 'pg';

const root = path.resolve(import.meta.dirname, '../../..');
try {
  process.loadEnvFile(path.join(root, '.env'));
} catch {
  /* env from the shell */
}
const DUMP = path.join(root, 'infra/public-demo/vantor_demo.dump');
const DISABLED = ['admin', 'simulator'];
/** The last simulated day; must match DEMO_TODAY on the API and NEXT_PUBLIC_DEMO_TODAY on the web. */
const DEMO_TODAY = process.env.DEMO_TODAY ?? '2026-01-23';

function bin(name) {
  const candidates = [process.env.PG_BIN, 'C:/Program Files/PostgreSQL/17/bin', 'C:/Program Files/PostgreSQL/16/bin'].filter(Boolean);
  for (const dir of candidates) {
    const p = path.join(dir, process.platform === 'win32' ? `${name}.exe` : name);
    if (fs.existsSync(p)) return p;
  }
  return name;
}

function need(key) {
  const v = process.env[key];
  if (!v || v.includes('change-me')) {
    console.error(`${key} belum diisi di .env`);
    process.exit(1);
  }
  return v;
}

/** libpq URL without Prisma's `?schema=` parameter. */
function libpq(url) {
  const u = new URL(url);
  u.searchParams.delete('schema');
  return u.toString();
}

function localDemoUrl() {
  const u = new URL(need('DATABASE_URL'));
  u.pathname = '/vantor_demo';
  return libpq(u.toString());
}

function run(cmd, args) {
  const r = spawnSync(bin(cmd), args, { stdio: ['ignore', 'inherit', 'inherit'] });
  if (r.status !== 0) {
    console.error(`${cmd} gagal (kode ${r.status ?? r.error?.message}).`);
    process.exit(1);
  }
}

function dump() {
  fs.mkdirSync(path.dirname(DUMP), { recursive: true });
  run('pg_dump', ['--format=custom', '--no-owner', '--no-acl', '--file', DUMP, '--dbname', localDemoUrl()]);
  console.log(`Dump selesai: ${path.relative(root, DUMP)} (${(fs.statSync(DUMP).size / 1e6).toFixed(1)} MB)`);
}

function restore() {
  if (!fs.existsSync(DUMP)) {
    console.error('Belum ada dump. Jalankan dulu: node scripts/public-demo-prepare.mjs dump');
    process.exit(1);
  }
  const target = libpq(need('PUBLIC_DEMO_DATABASE_URL'));
  run('pg_restore', ['--no-owner', '--no-acl', '--clean', '--if-exists', '--single-transaction', '--exit-on-error', '--dbname', target, DUMP]);
  console.log('Restore ke database demo publik selesai.');
}

/**
 * HR demo data (employees, schedules, 60 days of taps, leave) is generated relative to "today";
 * regenerate it around the demo day so HRD pages match the rest of the demo (ADR-030 clock).
 */
async function reseedHr() {
  const target = need('PUBLIC_DEMO_DATABASE_URL');
  const client = new pg.Client({ connectionString: libpq(target) });
  await client.connect();
  const { rows } = await client.query(`SELECT string_agg(format('%I.%I', schemaname, tablename), ', ') AS t FROM pg_tables WHERE schemaname = 'hr'`);
  if (rows[0].t) await client.query(`TRUNCATE ${rows[0].t} CASCADE`);
  await client.end();
  const r = spawnSync(process.execPath, ['--import', './scripts/demo-date-shim.mjs', '--import', 'tsx', 'prisma/seed-hr.ts'], {
    cwd: path.join(root, 'apps/api'),
    env: { ...process.env, DATABASE_URL: target, DEMO_TODAY },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  if (r.status !== 0) {
    console.error('Seed HR gagal.');
    process.exit(1);
  }
  console.log(`Data HR dibuat ulang di sekitar ${DEMO_TODAY}.`);
}

async function sanitize() {
  const password = need('PUBLIC_DEMO_PASSWORD');
  if (password.length < 8) {
    console.error('PUBLIC_DEMO_PASSWORD minimal 8 karakter.');
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: libpq(need('PUBLIC_DEMO_DATABASE_URL')) });
  await client.connect();
  try {
    await client.query('BEGIN');
    const demoHash = await hash(password);
    const lockedHash = await hash(randomBytes(32).toString('hex'));
    await client.query(`UPDATE core.users SET password_hash = $1, is_active = false WHERE username = ANY($2)`, [lockedHash, DISABLED]);
    const users = await client.query(`UPDATE core.users SET password_hash = $1, is_active = true WHERE NOT (username = ANY($2)) RETURNING username`, [demoHash, DISABLED]);
    await client.query(`DELETE FROM core.user_roles WHERE role_id IN (SELECT id FROM core.roles WHERE code = 'SIMULATOR')`);
    await client.query(
      `INSERT INTO core.user_roles (user_id, role_id)
       SELECT u.id, r.id FROM core.users u JOIN core.roles r ON r.code = 'MANAJER_HRD'
       WHERE u.username = 'direktur' ON CONFLICT DO NOTHING`,
    );
    await client.query('DELETE FROM core.sessions');
    await client.query('DELETE FROM core.ai_messages');
    await client.query('DELETE FROM core.ai_conversations');
    await client.query('DELETE FROM core.ai_settings');
    await client.query('COMMIT');
    console.log(`Sanitasi selesai: ${users.rowCount} akun demo memakai kata sandi publik; ${DISABLED.join(' & ')} dinonaktifkan.`);
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    await client.end();
  }
}

const cmd = process.argv[2];
if (cmd === 'dump') dump();
else if (cmd === 'restore') {
  restore();
  await reseedHr();
  await sanitize();
} else if (cmd === 'sanitize') await sanitize();
else {
  console.error('Pakai: node scripts/public-demo-prepare.mjs dump | restore | sanitize');
  process.exit(1);
}
