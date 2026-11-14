import type { ControlFlag } from '@vantor/contracts';

/** Cashier control thresholds (spec m7c C12, Pengaturan `pos.control*`). */
export type ControlThresholds = { voidsPerSession: number; noReceiptPerDay: number; discountPct: number; varianceRepeat: number };
export type ControlFigures = { maxVoidsInSession: number; noReceiptReturns: number; discountPct: number; variances7d: number; manualWeights: number };

/** Flags for one cashier-day; a zero threshold switches that check off. */
export function controlFlags(f: ControlFigures, t: ControlThresholds): ControlFlag[] {
  const flags: ControlFlag[] = [];
  if (t.voidsPerSession > 0 && f.maxVoidsInSession > t.voidsPerSession) flags.push('VOIDS');
  if (t.noReceiptPerDay > 0 && f.noReceiptReturns > t.noReceiptPerDay) flags.push('NO_RECEIPT');
  if (t.discountPct > 0 && f.discountPct > t.discountPct) flags.push('DISCOUNT');
  if (t.varianceRepeat > 0 && f.variances7d >= t.varianceRepeat) flags.push('VARIANCE');
  if (f.manualWeights >= 3) flags.push('MANUAL_WEIGHT');
  return flags;
}
