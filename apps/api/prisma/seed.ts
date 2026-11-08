/**
 * Reference-data seed (idempotent). Creates the case-study company, branches, default roles and the
 * admin user. Dummy business data is NOT seeded here: it comes from the Python simulator (ADR-007).
 *
 * Run: pnpm db:seed   (reads DATABASE_URL and SEED_ADMIN_* from the root .env)
 */
import path from 'node:path';
import { hash } from '@node-rs/argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { uuidv7 } from '@sinergi/domain-kit';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { ALL_PERMISSIONS } from '../src/modules/permissions.js';

try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../../../.env'));
} catch {
  /* env from shell */
}

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.replace(/\?.*$/, '') }) });

const BRANCHES = [
  { code: 'HO', name: 'Kantor Pusat Bekasi', kind: 'OFFICE' },
  { code: 'DC-CKR', name: 'Gudang Pusat Cikarang', kind: 'WAREHOUSE' },
  { code: 'TK-BKS', name: 'Toko Bekasi Kota', kind: 'STORE' },
  { code: 'TK-CBT', name: 'Toko Cibitung', kind: 'STORE' },
  { code: 'TK-TMB', name: 'Toko Tambun', kind: 'STORE' },
];

/** Default roles from docs/foundation/02 §5. Permissions grow as modules are built. */
const ROLES: { code: string; name: string; permissions: string[] | 'ALL' }[] = [
  { code: 'ADMIN', name: 'Admin IT', permissions: 'ALL' },
  { code: 'DIRECTOR', name: 'Direktur', permissions: ['core.product.view', 'core.audit.view'] },
  { code: 'PURCHASING_STAFF', name: 'Staff Purchasing', permissions: ['core.product.view', 'core.product.create', 'core.product.update'] },
  { code: 'WAREHOUSE_HEAD', name: 'Kepala Gudang', permissions: ['core.product.view'] },
  { code: 'CASHIER', name: 'Kasir', permissions: ['core.product.view'] },
];

export async function seed(db: PrismaClient = prisma, opts = { adminPassword: process.env.SEED_ADMIN_PASSWORD }) {
  const adminUsername = process.env.SEED_ADMIN_USERNAME ?? 'admin';
  if (!opts.adminPassword || opts.adminPassword === 'change-me') {
    throw new Error('Set SEED_ADMIN_PASSWORD in .env (min 8 chars)');
  }

  const company = await db.company.upsert({
    where: { code: 'SMD' },
    create: { id: uuidv7(), code: 'SMD', name: 'PT Sumber Makmur Distribusi' },
    update: {},
  });

  const branchIds: string[] = [];
  for (const b of BRANCHES) {
    const row = await db.branch.upsert({
      where: { companyId_code: { companyId: company.id, code: b.code } },
      create: { id: uuidv7(), companyId: company.id, ...b },
      update: { name: b.name, kind: b.kind },
    });
    branchIds.push(row.id);
  }

  for (const p of ALL_PERMISSIONS) {
    await db.permission.upsert({ where: { key: p.key }, create: p, update: { description: p.description } });
  }

  const roleIds: Record<string, string> = {};
  for (const r of ROLES) {
    const role = await db.role.upsert({
      where: { code: r.code },
      create: { id: uuidv7(), code: r.code, name: r.name },
      update: { name: r.name },
    });
    roleIds[r.code] = role.id;
    const keys = r.permissions === 'ALL' ? ALL_PERMISSIONS.map((p) => p.key) : r.permissions;
    await db.rolePermission.createMany({
      data: keys.map((k) => ({ roleId: role.id, permissionKey: k })),
      skipDuplicates: true,
    });
  }

  const passwordHash = await hash(opts.adminPassword);
  const admin = await db.user.upsert({
    where: { username: adminUsername },
    create: { id: uuidv7(), companyId: company.id, username: adminUsername, fullName: 'Administrator', passwordHash },
    update: { passwordHash, isActive: true },
  });
  await db.userRole.createMany({ data: [{ userId: admin.id, roleId: roleIds.ADMIN! }], skipDuplicates: true });
  await db.userBranchAccess.createMany({
    data: branchIds.map((branchId) => ({ userId: admin.id, branchId })),
    skipDuplicates: true,
  });

  return { companyId: company.id, adminId: admin.id, roleIds, branchIds };
}

// Run only when executed directly (the integration tests import `seed`).
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  seed()
    .then((r) => console.log(`Seed OK — company ${r.companyId}, admin ${r.adminId}`))
    .catch((e: unknown) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => void prisma.$disconnect());
}
