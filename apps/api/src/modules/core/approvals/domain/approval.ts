import { DomainError, Money } from '@vantor/domain-kit';

/** Pure approval rules (ADR-010). No I/O: every rule here is unit-tested. */

export type Rule = {
  id: string;
  docType: string;
  level: number;
  approverRoleId: string;
  minAmount: string | null;
  branchId: string | null;
  isActive: boolean;
};

export type PlannedStep = { level: number; approverRoleId: string; ruleId: string };

/**
 * CORE-R13: steps come from active rules of the doc type whose minimum ≤ amount and whose branch is
 * the document's branch or company-wide. One step per level; a branch-specific rule beats a
 * company-wide rule on the same level. Empty result ⇒ AUTO_APPROVED (CORE-R15).
 */
export function planSteps(rules: Rule[], input: { docType: string; amount: string | null; branchId: string | null }): PlannedStep[] {
  const amount = input.amount === null ? null : Money.of(input.amount);
  const matching = rules.filter((r) => {
    if (!r.isActive || r.docType !== input.docType) return false;
    if (r.branchId !== null && r.branchId !== input.branchId) return false;
    if (r.minAmount === null) return true;
    // A rule with a minimum only applies when the document has an amount reaching it.
    return amount !== null && !amount.lessThan(r.minAmount);
  });

  const byLevel = new Map<number, Rule>();
  for (const r of matching) {
    const current = byLevel.get(r.level);
    if (!current || (current.branchId === null && r.branchId !== null)) byLevel.set(r.level, r);
  }
  return [...byLevel.values()]
    .sort((a, b) => a.level - b.level)
    .map((r) => ({ level: r.level, approverRoleId: r.approverRoleId, ruleId: r.id }));
}

export type StepState = { level: number; approverRoleId: string; status: 'WAITING' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'SKIPPED' };
export type RequestState = {
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'AUTO_APPROVED';
  requesterId: string;
  branchId: string | null;
  currentLevel: number | null;
  steps: StepState[];
};
export type Decider = { userId: string; roleIds: string[]; branchIds: string[] };

/** Why a user cannot decide now, or null if they can (CORE-R04, CORE-R14). */
export function cannotDecideReason(req: RequestState, who: Decider): string | null {
  if (req.status !== 'PENDING') return 'Permintaan ini sudah tidak menunggu keputusan.';
  if (req.requesterId === who.userId) return 'Pengaju tidak boleh menyetujui permintaannya sendiri.';
  const step = req.steps.find((s) => s.level === req.currentLevel && s.status === 'PENDING');
  if (!step) return 'Tidak ada langkah yang aktif.';
  if (!who.roleIds.includes(step.approverRoleId)) return 'Anda bukan penyetuju untuk langkah ini.';
  if (req.branchId !== null && !who.branchIds.includes(req.branchId)) return 'Anda tidak punya akses ke cabang dokumen ini.';
  return null;
}

export type DecisionResult = {
  steps: StepState[];
  status: RequestState['status'];
  currentLevel: number | null;
  decidedLevel: number;
  /** True when the whole request reached a final state (event must be published). */
  final: boolean;
};

/** Apply APPROVE/REJECT to the active step and compute the next request state. */
export function decide(req: RequestState, who: Decider, decision: 'APPROVE' | 'REJECT'): DecisionResult {
  const reason = cannotDecideReason(req, who);
  if (reason) throw new DomainError('CORE_APPROVAL_DECIDE_FORBIDDEN', reason);

  const level = req.currentLevel!;
  const steps = req.steps.map((s) => ({ ...s }));
  const active = steps.find((s) => s.level === level)!;

  if (decision === 'REJECT') {
    active.status = 'REJECTED';
    for (const s of steps) if (s.status === 'WAITING') s.status = 'SKIPPED';
    return { steps, status: 'REJECTED', currentLevel: null, decidedLevel: level, final: true };
  }

  active.status = 'APPROVED';
  const next = steps.filter((s) => s.status === 'WAITING').sort((a, b) => a.level - b.level)[0];
  if (!next) return { steps, status: 'APPROVED', currentLevel: null, decidedLevel: level, final: true };
  next.status = 'PENDING';
  return { steps, status: 'PENDING', currentLevel: next.level, decidedLevel: level, final: false };
}
