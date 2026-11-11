/**
 * Reference-data seed (idempotent). Creates the case-study company, branches, warehouses, roles,
 * document formats, approval rules, the admin user and (optionally) demo approvers.
 * Dummy business data is NOT seeded here: it comes from the Python simulator (ADR-007).
 *
 * Run: pnpm db:seed   (reads DATABASE_URL, SEED_ADMIN_* and SEED_DEMO_PASSWORD from the root .env)
 */
import path from 'node:path';
import { hash } from '@node-rs/argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { uuidv7 } from '@vantor/domain-kit';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { ALL_PERMISSIONS } from '../src/modules/permissions.js';
import { DEFAULT_CASH_ACCOUNTS, DEFAULT_COA, DEFAULT_MAPPINGS, typeOfGroup } from '../src/modules/accounting/domain/default-coa.js';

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
const VIEW = ['core.product.view'];
const MASTER_VIEW = ['core.partner.view', 'core.price.view'];
const DECIDE = 'core.approval.decide';
// M2 inventory (spec m2-inventory, decisions/staff-engineer/m2-inventory).
const STOCK = 'inventory.stock.view';
const COST = 'inventory.stock.view_cost';
// M3 purchasing (spec m3-purchasing, decisions/staff-engineer/m3-purchasing).
const PO_VIEW = 'purchasing.order.view';
// M4 accounting (spec m4-accounting).
const REPORT = 'accounting.report.view';
const AP_VIEW = 'accounting.ap.view';
// M5 sales (spec m5-sales).
const SO_VIEW = 'sales.order.view';
const AR_VIEW = 'sales.ar.view';
const INV_MANAGE = [STOCK, COST, 'inventory.transfer.request', 'inventory.transfer.manage', 'inventory.transfer.receive', 'inventory.count.manage', 'inventory.adjustment.create', 'inventory.reorder.manage'];
const ROLES: { code: string; name: string; permissions: string[] | 'ALL'; isSystem?: boolean }[] = [
  { code: 'ADMIN', name: 'Admin IT', permissions: 'ALL', isSystem: true },
  {
    code: 'DIRECTOR',
    name: 'Direktur',
    permissions: [...VIEW, ...MASTER_VIEW, DECIDE, 'core.audit.view', 'core.system.view', 'core.setting.view', 'core.branch.view', 'core.user.view', STOCK, COST, PO_VIEW, REPORT, AP_VIEW, SO_VIEW, AR_VIEW],
  },
  { code: 'OPS_MANAGER', name: 'Manajer Operasional', permissions: [...VIEW, DECIDE, 'core.branch.view', ...INV_MANAGE, PO_VIEW, 'purchasing.request.create'] },
  { code: 'SALES_MANAGER', name: 'Manajer Penjualan', permissions: [...VIEW, ...MASTER_VIEW, DECIDE, 'core.partner.manage', 'core.price.manage', 'core.datahub.import', 'core.datahub.export', STOCK, 'core.branch.view', SO_VIEW, 'sales.order.manage', 'sales.return.manage', AR_VIEW, 'core.promo.manage'] },
  { code: 'SALES_ADMIN', name: 'Admin Sales', permissions: [...VIEW, ...MASTER_VIEW, STOCK, 'core.branch.view', SO_VIEW, 'sales.order.manage', 'sales.delivery.manage', 'sales.return.manage', AR_VIEW] },
  { code: 'SALESMAN', name: 'Salesman', permissions: [...VIEW, ...MASTER_VIEW, STOCK, SO_VIEW, 'sales.order.manage', 'sales.collection.create', 'sales.return.manage'] },
  { code: 'FINANCE_MANAGER', name: 'Manajer Keuangan', permissions: [...VIEW, ...MASTER_VIEW, DECIDE, 'core.setting.view', 'core.setting.manage', STOCK, COST, PO_VIEW, 'purchasing.invoice.manage', 'core.branch.view', REPORT, AP_VIEW, 'accounting.payment.manage', 'accounting.period.manage', SO_VIEW, AR_VIEW, 'sales.receipt.manage'] },
  { code: 'ACCOUNTANT', name: 'Akuntan', permissions: [...VIEW, ...MASTER_VIEW, 'core.branch.view', STOCK, COST, PO_VIEW, REPORT, AP_VIEW, 'accounting.coa.manage', 'accounting.journal.manage', 'accounting.cash.manage', SO_VIEW, AR_VIEW] },
  { code: 'FINANCE_STAFF', name: 'Staf Keuangan', permissions: [...VIEW, ...MASTER_VIEW, 'core.branch.view', PO_VIEW, AP_VIEW, 'accounting.payment.manage', 'accounting.cash.manage', SO_VIEW, AR_VIEW, 'sales.receipt.manage'] },
  { code: 'PURCHASING_STAFF', name: 'Staff Purchasing', permissions: [...VIEW, ...MASTER_VIEW, 'core.product.create', 'core.product.update', 'core.category.manage', 'core.partner.manage', 'core.datahub.import', 'core.datahub.export', STOCK, COST, 'inventory.reorder.manage', PO_VIEW, 'purchasing.order.manage', 'purchasing.return.manage', 'purchasing.invoice.manage'] },
  {
    code: 'WAREHOUSE_HEAD',
    name: 'Kepala Gudang',
    permissions: [...VIEW, DECIDE, 'core.branch.view', ...INV_MANAGE, 'core.datahub.import', 'core.datahub.export', PO_VIEW, 'purchasing.request.create', 'purchasing.receipt.create', 'purchasing.return.manage', SO_VIEW, 'sales.delivery.manage', 'sales.return.manage'],
  },
  {
    code: 'STORE_HEAD',
    name: 'Kepala Toko',
    permissions: [...VIEW, DECIDE, STOCK, 'inventory.transfer.request', 'inventory.transfer.receive', 'inventory.count.manage', 'inventory.adjustment.create'],
  },
  { code: 'CASHIER', name: 'Kasir', permissions: [...VIEW, STOCK] },
];

/** Warehouses and rack locations per branch (docs/foundation/02 §2). */
type Loc = [code: string, name: string, type: string];
const STORE_LOCATIONS: Loc[] = [
  ['RAK-DISPLAY', 'Rak display toko', 'DISPLAY'],
  ['GUDANG-BELAKANG', 'Gudang belakang toko', 'STORAGE'],
];
const WAREHOUSES: { branch: string; code: string; name: string; locations: Loc[] }[] = [
  {
    branch: 'DC-CKR',
    code: 'GD-CKR',
    name: 'Gudang Utama Cikarang',
    locations: [
      ['A-01-01', 'Zona A rak 01 tingkat 01', 'STORAGE'],
      ['A-01-02', 'Zona A rak 01 tingkat 02', 'STORAGE'],
      ['B-01-01', 'Zona B rak 01 tingkat 01', 'STORAGE'],
      ['STG-01', 'Area staging pengiriman', 'STAGING'],
      ['KRT-01', 'Karantina barang rusak/ED', 'QUARANTINE'],
    ],
  },
  { branch: 'TK-BKS', code: 'GD-BKS', name: 'Gudang Toko Bekasi', locations: STORE_LOCATIONS },
  { branch: 'TK-CBT', code: 'GD-CBT', name: 'Gudang Toko Cibitung', locations: STORE_LOCATIONS },
  { branch: 'TK-TMB', code: 'GD-TMB', name: 'Gudang Toko Tambun', locations: STORE_LOCATIONS },
];

/** Document number formats (ADR-010). */
const STD = '{TYPE}/{BRANCH}/{YYYY}/{MM}/{SEQ:5}';
const FORMATS: [docType: string, name: string, pattern: string, reset: 'MONTHLY' | 'YEARLY' | 'NEVER'][] = [
  ['PR', 'Purchase Request', STD, 'MONTHLY'],
  ['PO', 'Purchase Order', STD, 'MONTHLY'],
  ['GR', 'Penerimaan Barang', STD, 'MONTHLY'],
  ['PI', 'Tagihan Supplier', STD, 'MONTHLY'],
  ['PAY', 'Pembayaran Supplier', STD, 'MONTHLY'],
  ['SO', 'Sales Order', STD, 'MONTHLY'],
  ['DO', 'Surat Jalan', STD, 'MONTHLY'],
  ['SI', 'Faktur Penjualan', STD, 'MONTHLY'],
  ['RCV', 'Pelunasan Pelanggan', STD, 'MONTHLY'],
  ['TRF', 'Transfer Stok', STD, 'MONTHLY'],
  ['ADJ', 'Penyesuaian Stok', STD, 'MONTHLY'],
  ['CNT', 'Stock Opname', STD, 'MONTHLY'],
  ['PRT', 'Retur Pembelian', STD, 'MONTHLY'],
  ['POS', 'Transaksi Kasir', '{BRANCH}{YY}{MM}{SEQ:6}', 'MONTHLY'],
  ['JV', 'Jurnal Manual', '{TYPE}/{YYYY}/{MM}/{SEQ:5}', 'MONTHLY'],
  ['JU', 'Jurnal Otomatis', '{TYPE}/{YYYY}/{MM}/{SEQ:6}', 'MONTHLY'],
  ['CB', 'Bukti Kas/Bank', STD, 'MONTHLY'],
  ['SRT', 'Retur Penjualan', STD, 'MONTHLY'],
  ['DEP', 'Setoran Salesman', STD, 'MONTHLY'],
  ['TEST', 'Uji Aturan Approval', 'UJI/{BRANCH}/{YYYY}/{SEQ:4}', 'YEARLY'],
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
  const branchByCode: Record<string, string> = {};
  for (const b of BRANCHES) {
    const row = await db.branch.upsert({
      where: { companyId_code: { companyId: company.id, code: b.code } },
      create: { id: uuidv7(), companyId: company.id, ...b },
      update: {},
    });
    branchIds.push(row.id);
    branchByCode[b.code] = row.id;
  }

  for (const p of ALL_PERMISSIONS) {
    await db.permission.upsert({ where: { key: p.key }, create: p, update: { description: p.description } });
  }

  const roleIds: Record<string, string> = {};
  for (const r of ROLES) {
    const role = await db.role.upsert({
      where: { code: r.code },
      create: { id: uuidv7(), code: r.code, name: r.name, isSystem: r.isSystem ?? false },
      update: { isSystem: r.isSystem ?? false },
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

  // ─── M1b: price lists (also created by the M1b migration for existing companies) ─
  for (const [code, name, channel] of [
    ['RETAIL', 'Retail (toko)', 'RETAIL'],
    ['GROSIR-1', 'Grosir 1 (warung/toko kecil)', 'WHOLESALE'],
    ['GROSIR-2', 'Grosir 2 (agen/minimarket)', 'WHOLESALE'],
  ] as const) {
    await db.priceList.upsert({
      where: { companyId_code: { companyId: company.id, code } },
      create: { id: uuidv7(), companyId: company.id, code, name, channel },
      update: {},
    });
  }
  // A default category so products can be created right after a fresh install.
  await db.category.upsert({
    where: { companyId_code: { companyId: company.id, code: 'UMUM' } },
    create: { id: uuidv7(), companyId: company.id, code: 'UMUM', name: 'Umum' },
    update: {},
  });

  // ─── M1a: warehouses & locations ────────────────────────────────────────
  for (const w of WAREHOUSES) {
    const wh = await db.warehouse.upsert({
      where: { companyId_code: { companyId: company.id, code: w.code } },
      create: { id: uuidv7(), companyId: company.id, branchId: branchByCode[w.branch]!, code: w.code, name: w.name },
      update: {},
    });
    for (const [code, name, type] of w.locations) {
      await db.location.upsert({
        where: { warehouseId_code: { warehouseId: wh.id, code } },
        create: { id: uuidv7(), warehouseId: wh.id, code, name, type },
        update: {},
      });
    }
  }

  // ─── M1a: document formats (never overwrite an admin's change) ─────────
  for (const [docType, name, pattern, resetPeriod] of FORMATS) {
    await db.documentFormat.upsert({
      where: { companyId_docType: { companyId: company.id, docType } },
      create: { companyId: company.id, docType, name, pattern, resetPeriod },
      update: {},
    });
  }

  // ─── M1a: approval rules, policy from docs/foundation/02 §7 (only on first seed) ─
  if ((await db.approvalRule.count({ where: { companyId: company.id } })) === 0) {
    const rule = (docType: string, level: number, role: string, minAmount: string | null) => ({
      id: uuidv7(),
      companyId: company.id,
      docType,
      level,
      approverRoleId: roleIds[role]!,
      minAmount,
    });
    await db.approvalRule.createMany({
      data: [
        rule('PO', 1, 'OPS_MANAGER', '0'),
        rule('PO', 2, 'DIRECTOR', '50000000'),
        rule('TEST', 1, 'OPS_MANAGER', '0'),
        rule('TEST', 2, 'DIRECTOR', '50000000'),
        rule('ADJ', 1, 'WAREHOUSE_HEAD', '0'),
        rule('ADJ', 2, 'OPS_MANAGER', '1000000'),
        rule('JV', 1, 'FINANCE_MANAGER', null),
      ],
    });
  }

  // ─── M3: supplier invoices that do not match need the finance manager (ADR-016). Added to
  // existing databases too, once, without touching rules an admin already changed.
  if ((await db.approvalRule.count({ where: { companyId: company.id, docType: 'PI' } })) === 0) {
    await db.approvalRule.create({ data: { id: uuidv7(), companyId: company.id, docType: 'PI', level: 1, approverRoleId: roleIds.FINANCE_MANAGER!, minAmount: null } });
  }

  // ─── M4: approval rules for payments, cash vouchers (>= Rp 5 jt) and manual journals ─
  for (const [docType, minAmount] of [['PAY', null], ['CB', '5000000']] as const) {
    if ((await db.approvalRule.count({ where: { companyId: company.id, docType } })) === 0) {
      await db.approvalRule.create({ data: { id: uuidv7(), companyId: company.id, docType, level: 1, approverRoleId: roleIds.FINANCE_MANAGER!, minAmount } });
    }
  }
  // ─── M5: SO (only submitted when it has a reason: limit, overdue, discount) and sales returns ─
  for (const docType of ['SO', 'SRT']) {
    if ((await db.approvalRule.count({ where: { companyId: company.id, docType } })) === 0) {
      await db.approvalRule.create({ data: { id: uuidv7(), companyId: company.id, docType, level: 1, approverRoleId: roleIds.SALES_MANAGER!, minAmount: null } });
    }
  }

  // ─── M4: chart of accounts (SAK EP), posting keys and cash/bank accounts (never overwritten) ─
  const accountIds: Record<string, string> = {};
  for (const a of DEFAULT_COA) {
    const row = await db.account.upsert({
      where: { companyId_code: { companyId: company.id, code: a.code } },
      create: { id: uuidv7(), companyId: company.id, code: a.code, name: a.name, type: typeOfGroup(a.group), reportGroup: a.group, parentId: a.parent ? accountIds[a.parent]! : null, isPostable: a.postable },
      update: {},
    });
    accountIds[a.code] = row.id;
  }
  for (const [key, code] of Object.entries(DEFAULT_MAPPINGS)) {
    if (!accountIds[code]) continue;
    await db.accountMapping.upsert({ where: { companyId_key: { companyId: company.id, key } }, create: { companyId: company.id, key, accountId: accountIds[code] }, update: {} });
  }
  for (const [code, name, kind, branch, gl, bankName] of DEFAULT_CASH_ACCOUNTS) {
    const accountId = accountIds[gl];
    if (!accountId || (await db.cashAccount.findUnique({ where: { accountId } }))) continue;
    await db.cashAccount.upsert({
      where: { companyId_code: { companyId: company.id, code } },
      create: { id: uuidv7(), companyId: company.id, code, name, kind, accountId, branchId: branchByCode[branch]!, bankName },
      update: {},
    });
  }

  // ─── Demo approvers, only when SEED_DEMO_PASSWORD is set ────────────────
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  if (demoPassword && demoPassword !== 'change-me') {
    const demoHash = await hash(demoPassword);
    const demo: [username: string, fullName: string, role: string, branches: string[]][] = [
      ['manajer.ops', 'Budi Santoso', 'OPS_MANAGER', branchIds],
      ['direktur', 'Hendra Wijaya', 'DIRECTOR', branchIds],
      // The DC head oversees store stock too (approves store adjustments, L1 of ADJ).
      ['kepala.gudang', 'Siti Rahma', 'WAREHOUSE_HEAD', ['DC-CKR', 'TK-BKS', 'TK-CBT', 'TK-TMB'].map((c) => branchByCode[c]!)],
      ['kepala.toko', 'Dewi Lestari', 'STORE_HEAD', [branchByCode['TK-BKS']!]],
      ['staf.purchasing', 'Rina Wulandari', 'PURCHASING_STAFF', ['HO', 'DC-CKR'].map((c) => branchByCode[c]!)],
      ['manajer.keuangan', 'Agus Setiawan', 'FINANCE_MANAGER', branchIds],
      ['akuntan', 'Maya Puspita', 'ACCOUNTANT', branchIds],
      ['staf.keuangan', 'Fajar Nugroho', 'FINANCE_STAFF', branchIds],
      ['manajer.sales', 'Lina Marlina', 'SALES_MANAGER', branchIds],
      ['admin.sales', 'Yuni Kartika', 'SALES_ADMIN', ['HO', 'DC-CKR'].map((c) => branchByCode[c]!)],
      ['salesman.1', 'Dedi Kurniawan', 'SALESMAN', ['HO', 'DC-CKR'].map((c) => branchByCode[c]!)],
      ['salesman.2', 'Rudi Hartono', 'SALESMAN', ['HO', 'DC-CKR'].map((c) => branchByCode[c]!)],
    ];
    for (const [username, fullName, role, branches] of demo) {
      const u = await db.user.upsert({
        where: { username },
        create: { id: uuidv7(), companyId: company.id, username, fullName, passwordHash: demoHash },
        update: {},
      });
      await db.userRole.createMany({ data: [{ userId: u.id, roleId: roleIds[role]! }], skipDuplicates: true });
      await db.userBranchAccess.createMany({ data: branches.map((branchId) => ({ userId: u.id, branchId })), skipDuplicates: true });
    }
  }

  return { companyId: company.id, adminId: admin.id, roleIds, branchIds, branchByCode };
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
