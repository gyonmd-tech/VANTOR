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
import { setupPayrollCompany } from '../src/modules/payroll/setup.js';
import type { Tx } from '../src/platform/prisma/prisma.service.js';
import { DEFAULT_CASH_ACCOUNTS, DEFAULT_COA, DEFAULT_MAPPINGS, typeOfGroup } from '../src/modules/accounting/domain/default-coa.js';

try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../../../.env'));
} catch {
  /* env from shell */
}

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
// Sessions in UTC: see PG_UTC in src/platform/prisma/prisma.service.ts.
/** Prisma's `schema` parameter removed; sslmode and the rest kept (hosted databases). */
const pgUrl = (raw: string) => {
  const u = new URL(raw);
  u.searchParams.delete('schema');
  return u.toString();
};
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: pgUrl(url), options: '-c timezone=UTC' }) });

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
// M6 distribution (spec m6-distribution).
const PICK_VIEW = 'distribution.picklist.view';
const TRIP_VIEW = 'distribution.trip.view';
const DIST_REPORT = 'distribution.report.view';
const FLEET = ['core.vehicle.manage', 'core.employee.manage'];
// M7 POS (spec m7-pos).
const POS_CASHIER = ['pos.sale.create', 'pos.session.manage'];
const POS_HEAD = [...POS_CASHIER, 'pos.override.approve', 'pos.terminal.manage', 'pos.cash.manage', 'pos.report.view'];
const INV_MANAGE = [STOCK, COST, 'inventory.transfer.request', 'inventory.transfer.manage', 'inventory.transfer.receive', 'inventory.count.manage', 'inventory.adjustment.create', 'inventory.reorder.manage'];
// M8 (ADR-031): Analitik pages per role, and who decides forecast-based min/max proposals.
const AN = { sales: 'analytics.sales.view', stock: 'analytics.stock.view', finance: 'analytics.finance.view', store: 'analytics.store.view', delivery: 'analytics.delivery.view' };
const M8_GRANTS: Record<string, string[]> = {
  DIRECTOR: [...Object.values(AN), 'inventory.reorder.approve'],
  OPS_MANAGER: [AN.sales, AN.stock, AN.store, AN.delivery, 'inventory.reorder.approve'],
  SALES_MANAGER: [AN.sales, AN.finance],
  FINANCE_MANAGER: [AN.finance, AN.sales],
  ACCOUNTANT: [AN.finance],
  PURCHASING_STAFF: [AN.stock],
  WAREHOUSE_HEAD: [AN.stock],
  STORE_HEAD: [AN.store],
  DISPATCHER: [AN.delivery],
};

/** M9a (ADR-033): who may watch the Kantor 3D (ADMIN gets it through ALL). */
const M9_GRANTS: Record<string, string[]> = {
  DIRECTOR: ['office.scene.view'],
  OPS_MANAGER: ['office.scene.view'],
  SALES_MANAGER: ['office.scene.view'],
  FINANCE_MANAGER: ['office.scene.view'],
};

/** M11 (ADR-041): finance sees amounts and pays salaries; HR roles get theirs from PayrollSetupService. */
const M11_GRANTS: Record<string, string[]> = {
  FINANCE_MANAGER: ['payroll.run.view', 'payroll.amount.view', 'payroll.run.pay'],
};

const ROLES: { code: string; name: string; permissions: string[] | 'ALL'; isSystem?: boolean }[] = [
  { code: 'ADMIN', name: 'Admin IT', permissions: 'ALL', isSystem: true },
  {
    code: 'DIRECTOR',
    name: 'Direktur',
    permissions: [...VIEW, ...MASTER_VIEW, DECIDE, 'core.audit.view', 'core.system.view', 'core.setting.view', 'core.branch.view', 'core.user.view', STOCK, COST, PO_VIEW, REPORT, AP_VIEW, SO_VIEW, AR_VIEW, TRIP_VIEW, DIST_REPORT, 'pos.report.view'],
  },
  { code: 'OPS_MANAGER', name: 'Manajer Operasional', permissions: [...VIEW, DECIDE, 'core.branch.view', ...INV_MANAGE, PO_VIEW, 'purchasing.request.create', ...FLEET, PICK_VIEW, TRIP_VIEW, DIST_REPORT, 'pos.terminal.manage', 'pos.cash.manage', 'pos.report.view'] },
  { code: 'SALES_MANAGER', name: 'Manajer Penjualan', permissions: [...VIEW, ...MASTER_VIEW, DECIDE, 'core.partner.manage', 'core.price.manage', 'core.datahub.import', 'core.datahub.export', STOCK, 'core.branch.view', SO_VIEW, 'sales.order.manage', 'sales.return.manage', AR_VIEW, 'core.promo.manage'] },
  { code: 'SALES_ADMIN', name: 'Admin Sales', permissions: [...VIEW, ...MASTER_VIEW, STOCK, 'core.branch.view', SO_VIEW, 'sales.order.manage', 'sales.delivery.manage', 'sales.return.manage', AR_VIEW, PICK_VIEW] },
  { code: 'SALESMAN', name: 'Salesman', permissions: [...VIEW, ...MASTER_VIEW, STOCK, SO_VIEW, 'sales.order.manage', 'sales.collection.create', 'sales.return.manage'] },
  { code: 'FINANCE_MANAGER', name: 'Manajer Keuangan', permissions: [...VIEW, ...MASTER_VIEW, DECIDE, 'core.setting.view', 'core.setting.manage', STOCK, COST, PO_VIEW, 'purchasing.invoice.manage', 'core.branch.view', REPORT, AP_VIEW, 'accounting.payment.manage', 'accounting.period.manage', SO_VIEW, AR_VIEW, 'sales.receipt.manage', TRIP_VIEW, 'distribution.trip.settle', 'pos.settlement.manage', 'pos.provider.manage', 'pos.report.view', 'pos.cash.manage'] },
  { code: 'ACCOUNTANT', name: 'Akuntan', permissions: [...VIEW, ...MASTER_VIEW, 'core.branch.view', STOCK, COST, PO_VIEW, REPORT, AP_VIEW, 'accounting.coa.manage', 'accounting.journal.manage', 'accounting.cash.manage', SO_VIEW, AR_VIEW] },
  { code: 'FINANCE_STAFF', name: 'Staf Keuangan', permissions: [...VIEW, ...MASTER_VIEW, 'core.branch.view', PO_VIEW, AP_VIEW, 'accounting.payment.manage', 'accounting.cash.manage', SO_VIEW, AR_VIEW, 'sales.receipt.manage', TRIP_VIEW, 'distribution.trip.settle', 'pos.settlement.manage', 'pos.cash.manage', 'pos.report.view'] },
  { code: 'PURCHASING_STAFF', name: 'Staff Purchasing', permissions: [...VIEW, ...MASTER_VIEW, 'core.product.create', 'core.product.update', 'core.category.manage', 'core.partner.manage', 'core.datahub.import', 'core.datahub.export', STOCK, COST, 'inventory.reorder.manage', PO_VIEW, 'purchasing.order.manage', 'purchasing.return.manage', 'purchasing.invoice.manage'] },
  {
    code: 'WAREHOUSE_HEAD',
    name: 'Kepala Gudang',
    permissions: [...VIEW, DECIDE, 'core.branch.view', ...INV_MANAGE, 'core.datahub.import', 'core.datahub.export', PO_VIEW, 'purchasing.request.create', 'purchasing.receipt.create', 'purchasing.return.manage', SO_VIEW, 'sales.delivery.manage', 'sales.return.manage', PICK_VIEW, 'distribution.picklist.manage', TRIP_VIEW, DIST_REPORT],
  },
  {
    code: 'STORE_HEAD',
    name: 'Kepala Toko',
    permissions: [...VIEW, DECIDE, STOCK, 'inventory.transfer.request', 'inventory.transfer.receive', 'inventory.count.manage', 'inventory.adjustment.create', 'core.partner.view', ...POS_HEAD],
  },
  { code: 'CASHIER', name: 'Kasir', permissions: [...VIEW, STOCK, 'core.partner.view', ...POS_CASHIER] },
  // ADR-030: given to demo accounts only while the simulator runs against a dev/demo database.
  { code: 'SIMULATOR', name: 'Simulator (dev/demo)', permissions: ['core.sim.clock'] },
  {
    code: 'DISPATCHER',
    name: 'Dispatcher',
    permissions: [...VIEW, 'core.partner.view', 'core.branch.view', STOCK, SO_VIEW, 'sales.delivery.manage', ...FLEET, PICK_VIEW, 'distribution.picklist.manage', TRIP_VIEW, 'distribution.trip.manage', DIST_REPORT],
  },
  { code: 'DRIVER', name: 'Sopir', permissions: ['distribution.trip.drive'] },
];

/** Warehouses and rack locations per branch (docs/foundation/02 §2). */
type Loc = [code: string, name: string, type: string];
const STORE_LOCATIONS: Loc[] = [
  ['RAK-DISPLAY', 'Rak display toko', 'DISPLAY'],
  ['GUDANG-BELAKANG', 'Gudang belakang toko', 'STORAGE'],
  // M7: damaged/expired goods a customer brings back to the register (POS returns).
  ['KARANTINA', 'Karantina barang rusak/ED', 'QUARANTINE'],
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
  ['PCK', 'Pick List', STD, 'MONTHLY'],
  ['TRP', 'Trip Pengiriman', STD, 'MONTHLY'],
  ['STL', 'Tutup Trip', STD, 'MONTHLY'],
  ['PRN', 'Retur Kasir', '{BRANCH}R{YY}{MM}{SEQ:5}', 'MONTHLY'],
  ['SHF', 'Sesi Kasir', STD, 'MONTHLY'],
  ['SDP', 'Setoran Toko', STD, 'MONTHLY'],
  ['EDC', 'Pencairan EDC/QRIS', STD, 'MONTHLY'],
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
    await db.permission.upsert({ where: { key: p.key }, create: { key: p.key, description: p.description }, update: { description: p.description } });
  }

  const roleIds: Record<string, string> = {};
  for (const r of ROLES) {
    const role = await db.role.upsert({
      where: { code: r.code },
      create: { id: uuidv7(), code: r.code, name: r.name, isSystem: r.isSystem ?? false },
      update: { isSystem: r.isSystem ?? false },
    });
    roleIds[r.code] = role.id;
    // ADR-030: 'ALL' (ADMIN) excludes permissions marked admin: false (the simulator clock).
    // M9b (ADR-035): every role may ask the assistant (its tools still follow each role's permissions).
    const keys = r.permissions === 'ALL' ? ALL_PERMISSIONS.filter((p) => p.admin !== false).map((p) => p.key) : [...r.permissions, ...(M8_GRANTS[r.code] ?? []), ...(M9_GRANTS[r.code] ?? []), ...(M11_GRANTS[r.code] ?? []), 'assistant.chat.use'];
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

  // ─── M6: a trip expense at/above the limit (setting `distribution`) goes to the operations manager ─
  if ((await db.approvalRule.count({ where: { companyId: company.id, docType: 'TRIP_EXPENSE' } })) === 0) {
    await db.approvalRule.create({ data: { id: uuidv7(), companyId: company.id, docType: 'TRIP_EXPENSE', level: 1, approverRoleId: roleIds.OPS_MANAGER!, minAmount: null } });
  }

  // ─── M6: fleet & crew of the case study (never overwritten) ─
  const dc = branchByCode['DC-CKR']!;
  for (const [code, plateNo, kind, cartons, kg] of [
    ['TRK-01', 'B 9123 KXA', 'TRUCK', '450', '4000'],
    ['TRK-02', 'B 9457 KXB', 'TRUCK', '450', '4000'],
    ['BOX-01', 'B 1782 FKC', 'BOX', '180', '1500'],
    ['PKP-01', 'B 9034 FAD', 'PICKUP', '80', '800'],
  ] as const) {
    await db.vehicle.upsert({ where: { companyId_code: { companyId: company.id, code } }, create: { id: uuidv7(), companyId: company.id, code, plateNo, kind, branchId: dc, capacityCartons: cartons, capacityKg: kg }, update: {} });
  }
  for (const [code, name, position, phone] of [
    ['SPR-01', 'Asep Saepudin', 'DRIVER', '0813-2000-0001'],
    ['SPR-02', 'Joko Prasetyo', 'DRIVER', '0813-2000-0002'],
    ['SPR-03', 'Ujang Sutisna', 'DRIVER', '0813-2000-0003'],
    ['SPR-04', 'Wawan Hermawan', 'DRIVER', '0813-2000-0004'],
    ['SPR-05', 'Slamet Riyadi', 'DRIVER', '0813-2000-0005'],
    ['SPR-06', 'Maman Suherman', 'DRIVER', '0813-2000-0006'],
    ['KNK-01', 'Dani Ramdani', 'HELPER', '0813-2000-0011'],
    ['KNK-02', 'Eko Purnomo', 'HELPER', '0813-2000-0012'],
    ['KNK-03', 'Yanto Sugiarto', 'HELPER', '0813-2000-0013'],
  ] as const) {
    await db.employee.upsert({ where: { companyId_code: { companyId: company.id, code } }, create: { id: uuidv7(), companyId: company.id, code, name, position, phone, branchId: dc }, update: {} });
  }

  // ─── M7: two cashier terminals per store and the payment providers (never overwritten) ─
  for (const store of ['TK-BKS', 'TK-CBT', 'TK-TMB']) {
    const wh = await db.warehouse.findFirst({ where: { companyId: company.id, branchId: branchByCode[store]! } });
    const loc = wh ? await db.location.findFirst({ where: { warehouseId: wh.id, type: 'DISPLAY' } }) : null;
    if (!wh || !loc) continue;
    for (const n of [1, 2]) {
      const code = `${store}-K${n}`;
      await db.posTerminal.upsert({ where: { companyId_code: { companyId: company.id, code } }, create: { id: uuidv7(), companyId: company.id, code, name: `Kasir ${n} ${store}`, branchId: branchByCode[store]!, warehouseId: wh.id, locationId: loc.id, receiptWidth: 80 }, update: {} });
    }
  }

  // ─── M11: payroll tariffs + approval chain (only on first setup)
  await setupPayrollCompany(db as unknown as Tx, company.id);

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

  // ─── M7: payment providers settle to the operating banks (MDR from the case study) ─
  const bank = (code: string) => db.cashAccount.findUnique({ where: { companyId_code: { companyId: company.id, code } }, select: { id: true } });
  for (const [code, name, method, mdr, bankCode] of [
    ['QRIS-BRI', 'QRIS BRI', 'QRIS', '0.7000', 'BCA-OPS'],
    ['EDC-BCA', 'EDC BCA (debit)', 'DEBIT', '0.1500', 'BCA-OPS'],
    ['EDC-MDR', 'EDC Mandiri (kartu kredit)', 'CREDIT_CARD', '1.8000', 'MDR-OPS'],
    ['GOPAY', 'GoPay', 'EWALLET', '0.7000', 'BCA-OPS'],
    ['OVO', 'OVO', 'EWALLET', '0.7000', 'BCA-OPS'],
    ['TRF-BCA', 'Transfer ke BCA', 'TRANSFER', '0.0000', 'BCA-OPS'],
  ] as const) {
    const b = await bank(bankCode);
    await db.posPaymentProvider.upsert({ where: { companyId_code: { companyId: company.id, code } }, create: { id: uuidv7(), companyId: company.id, code, name, method, mdrPct: mdr, bankCashAccountId: b?.id ?? null }, update: {} });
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
      ['dispatcher', 'Nanang Kosim', 'DISPATCHER', ['HO', 'DC-CKR'].map((c) => branchByCode[c]!)],
      ['sopir.1', 'Asep Saepudin', 'DRIVER', [dc]],
      ['sopir.2', 'Joko Prasetyo', 'DRIVER', [dc]],
      ['kasir.bks', 'Nur Aini', 'CASHIER', [branchByCode['TK-BKS']!]],
      ['kasir.cbt', 'Ika Pratiwi', 'CASHIER', [branchByCode['TK-CBT']!]],
      ['kasir.tmb', 'Wulan Sari', 'CASHIER', [branchByCode['TK-TMB']!]],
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
    // The two demo drivers log in at /driver as their employee record (DST-R08).
    for (const [username, code] of [['sopir.1', 'SPR-01'], ['sopir.2', 'SPR-02']] as const) {
      const u = await db.user.findUnique({ where: { username }, select: { id: true } });
      const e = await db.employee.findUnique({ where: { companyId_code: { companyId: company.id, code } } });
      if (u && e && !e.userId && !(await db.employee.findUnique({ where: { userId: u.id } }))) await db.employee.update({ where: { id: e.id }, data: { userId: u.id } });
    }
  }

  // ─── Profile identity per role (design 07–09): look, motto, skills. Created once, never overwritten. ─
  const PROFILES: Record<string, { motif: string; color: string; motto: string; skills: string[]; joined: string; phone: string }> = {
    [adminUsername]: { motif: 'TITIK', color: 'LILA', motto: 'Sistem jalan, semua tenang.', skills: ['Hak akses', 'Data Hub', 'Backup'], joined: '2018-02-01', phone: '0812-1000-0001' },
    'manajer.ops': { motif: 'KONTUR', color: 'PASIR', motto: 'Semua cabang terlayani tepat waktu.', skills: ['Operasional', 'Approval PO', 'Rute'], joined: '2017-06-12', phone: '0812-1000-0002' },
    direktur: { motif: 'JALUR', color: 'MALAM', motto: 'Tumbuh sehat, bukan sekadar besar.', skills: ['Strategi', 'Keuangan', 'Kemitraan'], joined: '2012-01-02', phone: '0812-1000-0003' },
    'kepala.gudang': { motif: 'RAK', color: 'LANGIT', motto: 'Rak rapi, stok pasti. Ada barang ED dekat? Kabari saya duluan.', skills: ['Opname', 'Forklift SIO', 'K3 Gudang', 'FEFO'], joined: '2019-03-04', phone: '0812-1000-0004' },
    'kepala.toko': { motif: 'TITIK', color: 'BATA', motto: 'Rak display penuh, pelanggan senang.', skills: ['Display', 'Kasir', 'Stok toko'], joined: '2020-08-17', phone: '0812-1000-0005' },
    'staf.purchasing': { motif: 'KEMASAN', color: 'DAUN', motto: 'Harga terbaik, barang tepat waktu.', skills: ['Negosiasi', 'PO', '3-way match'], joined: '2021-05-10', phone: '0812-1000-0006' },
    'manajer.keuangan': { motif: 'GELOMBANG', color: 'LILA', motto: 'Kas lancar, laporan tepat waktu.', skills: ['Tutup buku', 'Pajak', 'Arus kas'], joined: '2016-09-01', phone: '0812-1000-0007' },
    akuntan: { motif: 'GELOMBANG', color: 'LANGIT', motto: 'Debit sama dengan kredit, setiap hari.', skills: ['SAK EP', 'Rekonsiliasi', 'Jurnal'], joined: '2022-02-14', phone: '0812-1000-0008' },
    'staf.keuangan': { motif: 'TITIK', color: 'DAUN', motto: 'Bayar tepat waktu, tagih tepat jumlah.', skills: ['Pembayaran', 'Giro', 'Setoran'], joined: '2023-01-09', phone: '0812-1000-0009' },
    'manajer.sales': { motif: 'JALUR', color: 'BATA', motto: 'Pelanggan setia lahir dari janji yang ditepati.', skills: ['Promo', 'Kredit pelanggan', 'Coaching'], joined: '2015-11-23', phone: '0812-1000-0010' },
    'admin.sales': { motif: 'KEMASAN', color: 'LIMAU', motto: 'SO masuk, barang keluar, faktur rapi.', skills: ['Sales order', 'Surat jalan', 'Faktur'], joined: '2022-07-04', phone: '0812-1000-0011' },
    'salesman.1': { motif: 'JALUR', color: 'MALAM', motto: 'Pelanggan pulang senyum, faktur pulang lunas.', skills: ['Bekasi–Cikarang', 'Penagihan', 'Agen'], joined: '2022-01-17', phone: '0812-1000-0012' },
    'salesman.2': { motif: 'KONTUR', color: 'DAUN', motto: 'Satu kunjungan, satu solusi.', skills: ['Tambun–Cibitung', 'Warung', 'Minimarket'], joined: '2023-04-03', phone: '0812-1000-0013' },
    dispatcher: { motif: 'JALUR', color: 'LANGIT', motto: 'Truk penuh berangkat, truk kosong tidak pulang.', skills: ['Rute', 'Pick list', 'Armada'], joined: '2020-03-02', phone: '0812-1000-0014' },
    'sopir.1': { motif: 'JALUR', color: 'PASIR', motto: 'Barang sampai, pelanggan senyum.', skills: ['SIM B1', 'Bekasi–Cikarang', 'COD'], joined: '2019-09-16', phone: '0813-2000-0001' },
    'sopir.2': { motif: 'KONTUR', color: 'BATA', motto: 'Pelan asal selamat, tepat asal lengkap.', skills: ['SIM B1', 'Tambun–Cibitung'], joined: '2021-02-08', phone: '0813-2000-0002' },
    'kasir.bks': { motif: 'TITIK', color: 'LIMAU', motto: 'Scan cepat, kembalian pas.', skills: ['Kasir', 'Retur', 'QRIS'], joined: '2022-10-03', phone: '0813-3000-0001' },
    'kasir.cbt': { motif: 'GELOMBANG', color: 'LANGIT', motto: 'Senyum dulu, struk kemudian.', skills: ['Kasir', 'Display'], joined: '2023-03-13', phone: '0813-3000-0002' },
    'kasir.tmb': { motif: 'KEMASAN', color: 'DAUN', motto: 'Laci rapi, selisih nol.', skills: ['Kasir', 'Opname rak'], joined: '2023-07-24', phone: '0813-3000-0003' },
  };
  const profileUsers = await db.user.findMany({ where: { companyId: company.id, username: { in: Object.keys(PROFILES) } }, select: { id: true, username: true } });
  for (const u of profileUsers) {
    const p = PROFILES[u.username]!;
    await db.userProfile.upsert({
      where: { userId: u.id },
      create: { userId: u.id, motif: p.motif, color: p.color, motto: p.motto, skills: p.skills, phone: p.phone, joinedAt: new Date(`${p.joined}T00:00:00Z`) },
      update: {},
    });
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
