import { describe, expect, it } from 'vitest';
import { DomainError } from '@vantor/domain-kit';
import { cannotDecideReason, decide, planSteps, type RequestState, type Rule } from './approval.js';

const OPS = 'role-ops';
const DIR = 'role-dir';
const BKS = 'branch-bks';
const rule = (p: Partial<Rule>): Rule => ({
  id: Math.random().toString(36),
  docType: 'PO',
  level: 1,
  approverRoleId: OPS,
  minAmount: null,
  branchId: null,
  isActive: true,
  ...p,
});

// Case-study policy: PO < 50 jt → Ops manager; ≥ 50 jt → + Director (docs/foundation/02 §7).
const poRules = [rule({ level: 1, approverRoleId: OPS, minAmount: '0' }), rule({ level: 2, approverRoleId: DIR, minAmount: '50000000' })];

describe('planSteps (CORE-R13/R15)', () => {
  it('PO 60 jt needs two levels, PO 10 jt one level', () => {
    expect(planSteps(poRules, { docType: 'PO', amount: '60000000', branchId: null }).map((s) => s.approverRoleId)).toEqual([OPS, DIR]);
    expect(planSteps(poRules, { docType: 'PO', amount: '10000000', branchId: null }).map((s) => s.approverRoleId)).toEqual([OPS]);
  });

  it('minimum is inclusive', () => {
    expect(planSteps(poRules, { docType: 'PO', amount: '50000000.00', branchId: null })).toHaveLength(2);
  });

  it('no matching rule means auto-approve (empty plan)', () => {
    expect(planSteps(poRules, { docType: 'SO', amount: '1', branchId: null })).toEqual([]);
    expect(planSteps([rule({ isActive: false })], { docType: 'PO', amount: '1', branchId: null })).toEqual([]);
  });

  it('a rule with a minimum does not apply to documents without an amount', () => {
    expect(planSteps(poRules, { docType: 'PO', amount: null, branchId: null })).toEqual([]);
  });

  it('branch-specific rule overrides company-wide rule on the same level and is ignored elsewhere', () => {
    const rules = [rule({ level: 1, approverRoleId: OPS }), rule({ level: 1, approverRoleId: 'role-store-head', branchId: BKS })];
    expect(planSteps(rules, { docType: 'PO', amount: '5', branchId: BKS })[0]!.approverRoleId).toBe('role-store-head');
    expect(planSteps(rules, { docType: 'PO', amount: '5', branchId: 'other' })[0]!.approverRoleId).toBe(OPS);
  });
});

const pending = (): RequestState => ({
  status: 'PENDING',
  requesterId: 'u-req',
  branchId: BKS,
  currentLevel: 1,
  steps: [
    { level: 1, approverRoleId: OPS, status: 'PENDING' },
    { level: 2, approverRoleId: DIR, status: 'WAITING' },
  ],
});
const opsUser = { userId: 'u-ops', roleIds: [OPS], branchIds: [BKS] };
const dirUser = { userId: 'u-dir', roleIds: [DIR], branchIds: [BKS] };

describe('decide', () => {
  it('approve level 1 moves to level 2, then final approval', () => {
    const r1 = decide(pending(), opsUser, 'APPROVE');
    expect(r1).toMatchObject({ status: 'PENDING', currentLevel: 2, final: false });
    const r2 = decide({ ...pending(), currentLevel: 2, steps: r1.steps }, dirUser, 'APPROVE');
    expect(r2).toMatchObject({ status: 'APPROVED', currentLevel: null, final: true });
  });

  it('reject ends the request and skips waiting steps', () => {
    const r = decide(pending(), opsUser, 'REJECT');
    expect(r.status).toBe('REJECTED');
    expect(r.steps.map((s) => s.status)).toEqual(['REJECTED', 'SKIPPED']);
  });

  it('requester cannot approve own request (CORE-R04)', () => {
    expect(cannotDecideReason(pending(), { ...opsUser, userId: 'u-req' })).toMatch(/Pengaju/);
  });

  it('wrong role, wrong branch, or not pending are refused (CORE-R14)', () => {
    expect(cannotDecideReason(pending(), dirUser)).toMatch(/bukan penyetuju/);
    expect(cannotDecideReason(pending(), { ...opsUser, branchIds: [] })).toMatch(/cabang/);
    expect(cannotDecideReason({ ...pending(), status: 'APPROVED' }, opsUser)).toMatch(/tidak menunggu/);
    expect(() => decide(pending(), dirUser, 'APPROVE')).toThrow(DomainError);
  });
});
