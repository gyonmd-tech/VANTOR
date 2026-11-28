import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { uuidv7 } from '@vantor/domain-kit';
import { LOAN_DOC_TYPE, P, PAYROLL_DOC_TYPE } from '@vantor/contracts';
import { TARIFFS_2026 } from '@vantor/payroll-core';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { PAYROLL_PERMISSIONS } from './public/permissions.js';

/** First grant of the payroll permissions to the built-in roles (existing grants are never removed). */
const ROLE_GRANTS: Record<string, string[]> = {
  MANAJER_HRD: [P.payroll.view, P.payroll.prepare, P.payroll.amounts, P.payroll.pay, P.payroll.settings, P.approval.decide],
  STAF_HRD: [P.payroll.view, P.payroll.prepare],
  FINANCE_MANAGER: [P.payroll.view, P.payroll.amounts, P.payroll.pay],
};

/** Default approval chain for a payroll run (spec Q6 C): HRD manager → finance → director above Rp 500 jt. */
const DEFAULT_RULES: { level: number; role: string; minAmount: string | null }[] = [
  { level: 1, role: 'MANAJER_HRD', minAmount: null },
  { level: 2, role: 'FINANCE_MANAGER', minAmount: null },
  { level: 3, role: 'DIRECTOR', minAmount: '500000000.00' },
];

export const TARIFF_2026_VERSION = '2026-01-01';

/**
 * Bootstraps Penggajian (ADR-041 §5): permissions and their first grant to the built-in roles, and per
 * company the 2026 statutory tariffs plus the default approval chain (both only once, on first setup).
 */
@Injectable()
export class PayrollSetupService implements OnApplicationBootstrap {
  private readonly logger = new Logger('PayrollSetup');
  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.prisma.tx(
      async (tx) => {
        for (const p of PAYROLL_PERMISSIONS) await tx.permission.upsert({ where: { key: p.key }, create: { key: p.key, description: p.description }, update: {} });
      },
      { timeoutMs: 30_000 },
    );
    const companies = await this.prisma.company.findMany({ select: { id: true } });
    for (const c of companies) await this.setupCompany(c.id);
  }

  /** Role grants, tariffs and approval chain for a company (each only once). Idempotent. */
  async setupCompany(companyId: string): Promise<void> {
    const [granted, created] = await this.prisma.tx(async (tx) => [await grantPayrollRoles(tx, companyId), await setupPayrollCompany(tx, companyId)] as const);
    if (granted.length) this.logger.log(`Payroll permissions granted to ${granted.join(', ')}`);
    if (created) this.logger.log(`Payroll set up for company ${companyId}`);
  }
}

/** First-time payroll setup of one company (also used by the seed): tariffs once, then the default approval chain. */
export async function setupPayrollCompany(tx: Tx, companyId: string): Promise<boolean> {
  let created = false;
  if (!(await tx.payTaxTable.count({ where: { companyId } }))) {
    await tx.payTaxTable.create({ data: { companyId, version: TARIFF_2026_VERSION, effectiveFrom: new Date(`${TARIFF_2026_VERSION}T00:00:00Z`), data: TARIFFS_2026 as unknown as Prisma.InputJsonValue } });
    created = true;
  }
  const a = await ensureDefaultRules(tx, companyId);
  const b = await ensureDefaultRules(tx, companyId, LOAN_DOC_TYPE);
  return a || b || created;
}

const RULES_MARKER = 'payroll.default_rules';
/** Kasbon & loans: Finance decides after the supervisor and HR (v0.12.2). */
const LOAN_RULES: { level: number; role: string; minAmount: string | null }[] = [{ level: 1, role: 'FINANCE_MANAGER', minAmount: null }];

/**
 * The default approval chain, one level at a time: a level whose role does not exist yet (e.g. the HR
 * roles on a fresh install, created when the API first starts) is added as soon as the role appears.
 * Levels already handled are remembered in core.settings, so a rule an admin deleted never returns.
 */
export async function ensureDefaultRules(tx: Tx, companyId: string, docType: string = PAYROLL_DOC_TYPE): Promise<boolean> {
  const MARKER = docType === PAYROLL_DOC_TYPE ? RULES_MARKER : `payroll.default_rules.${docType}`;
  const DEFAULTS = docType === LOAN_DOC_TYPE ? LOAN_RULES : DEFAULT_RULES;
  const row = await tx.setting.findUnique({ where: { companyId_key: { companyId, key: MARKER } } });
  const done = new Set(((row?.value as { levels?: number[] } | null)?.levels ?? []) as number[]);
  // Installs from v0.12.0 already have their chain: treat existing levels as handled.
  const existing = await tx.approvalRule.findMany({ where: { companyId, docType }, select: { level: true } });
  if (!row && existing.length) for (const r of DEFAULTS) done.add(r.level);
  let changed = !row && existing.length > 0;
  let created = false;
  for (const r of DEFAULTS) {
    if (done.has(r.level)) continue;
    if (existing.some((e) => e.level === r.level)) {
      done.add(r.level);
      changed = true;
      continue;
    }
    const role = await tx.role.findUnique({ where: { code: r.role } });
    if (!role) continue;
    await tx.approvalRule.create({ data: { id: uuidv7(), companyId, docType, level: r.level, approverRoleId: role.id, minAmount: r.minAmount } });
    done.add(r.level);
    changed = created = true;
  }
  if (changed) {
    const value = { levels: [...done].sort() } as Prisma.InputJsonValue;
    await tx.setting.upsert({ where: { companyId_key: { companyId, key: MARKER } }, create: { companyId, key: MARKER, value }, update: { value } });
  }
  return created;
}

const GRANT_MARKER = 'payroll.role_grants';

/**
 * Gives each built-in role its payroll permissions the first time that role is seen (ROLE_GRANTS). Done
 * roles are remembered in core.settings, so a permission an admin later removes is never re-added.
 */
export async function grantPayrollRoles(tx: Tx, companyId: string): Promise<string[]> {
  const row = await tx.setting.findUnique({ where: { companyId_key: { companyId, key: GRANT_MARKER } } });
  const done = new Set(((row?.value as { roles?: string[] } | null)?.roles ?? []) as string[]);
  const granted: string[] = [];
  for (const [code, keys] of Object.entries(ROLE_GRANTS)) {
    if (done.has(code)) continue;
    const role = await tx.role.findUnique({ where: { code } });
    if (!role) continue;
    await tx.rolePermission.createMany({ data: keys.map((k) => ({ roleId: role.id, permissionKey: k })), skipDuplicates: true });
    done.add(code);
    granted.push(code);
  }
  if (granted.length) {
    const value = { roles: [...done] } as Prisma.InputJsonValue;
    await tx.setting.upsert({ where: { companyId_key: { companyId, key: GRANT_MARKER } }, create: { companyId, key: GRANT_MARKER, value }, update: { value } });
  }
  return granted;
}
