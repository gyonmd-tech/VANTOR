import { Money } from '@vantor/domain-kit';
import { bpjs, FULL_ENROLMENT, type BpjsEnrolment } from './bpjs.js';
import { overtimeBase, overtimePay, type OvertimeDay, type WorkWeek } from './overtime.js';
import { TARIFFS_2026, terCategory, type JkkRisk, type PtkpStatus, type Tariffs } from './tariffs.js';
import { grossUpTer, pph21Annual, pph21Daily, pph21Ter, roundRp } from './tax.js';

export type Frequency = 'MONTHLY' | 'WEEKLY';
export type TaxMethod = 'GROSS' | 'GROSS_UP';

export type FixedComponent = { code: string; label: string; amount: number | string };
export type PerDayComponent = { code: string; label: string; perDay: number | string };
export type Adjustment = { code: string; label: string; amount: number | string; taxable: boolean };
export type Installment = { ref: string; label: string; amount: number | string };

export type PayslipInput = {
  frequency: Frequency;
  /** Scheduled workdays in the period, and how many of them fall inside the employment (prorata). */
  workdays: number;
  employedWorkdays?: number;
  /** MONTHLY: fixed monthly components. WEEKLY: `dailyWage` × days present instead. */
  fixed: FixedComponent[];
  dailyWage?: number | string;
  perDay: PerDayComponent[];
  attendance: { present: number; absent: number; lateMinutes: number; overtime: OvertimeDay[] };
  rules: {
    workWeek: WorkWeek;
    /** Deduction per unpaid absent day = basic ÷ this (e.g. 25). 0 = no deduction. */
    absentDivisor: number;
    /** Deduction per late minute (after grace), rupiah. */
    latePerMinute: number;
    /** Net pay may not fall below this % of earnings because of loan instalments (PY-R05). */
    netFloorPct: number;
  };
  tax: { method: TaxMethod; ptkp: PtkpStatus; hasNpwp?: boolean };
  bpjs: { enrol?: BpjsEnrolment; risk?: JkkRisk; /** Charge BPJS in this run (weekly workers: once a month). */ charge?: boolean; /** Override wage base (e.g. daily wage × 25). */ wageBase?: number | string };
  adjustments?: Adjustment[];
  installments?: Installment[];
  /** December / leaving month: settle the year with Pasal 17 instead of TER. */
  annual?: { months: number; grossBefore: number | string; pensionBefore: number | string; withheldBefore: number | string; priorNeto?: number | string; priorWithheld?: number | string };
  tariffs?: Tariffs;
};

export type LineKind = 'EARNING' | 'DEDUCTION' | 'EMPLOYER';
export type PayslipLine = { code: string; label: string; kind: LineKind; amount: string; note?: string };

export type Payslip = {
  lines: PayslipLine[];
  /** Earnings after attendance deductions, before tax allowance. */
  earnings: string;
  /** Gross used for PPh 21: earnings + taxable adjustments + employer Kesehatan/JKK/JKM + tax allowance. */
  taxableGross: string;
  pph21: string;
  pph21Rate: number | null;
  taxAllowance: string;
  bpjsEmployee: string;
  bpjsEmployer: string;
  pensionContribution: string;
  deductions: string;
  net: string;
  /** What the company pays in total for this person (net + employee deductions + employer BPJS). */
  employerCost: string;
  deferred: { ref: string; label: string; amount: string }[];
  warnings: string[];
};

const m = (v: number | string | Money) => (v instanceof Money ? v : Money.of(v));

/** One person's payslip for one period. Pure: every number comes from the input and the tariffs. */
export function payslip(i: PayslipInput): Payslip {
  const t = i.tariffs ?? TARIFFS_2026;
  const lines: PayslipLine[] = [];
  const warnings: string[] = [];
  const earn = (code: string, label: string, amount: Money, note?: string) => !amount.isZero() && lines.push({ code, label, kind: 'EARNING', amount: amount.toString(), note });
  const deduct = (code: string, label: string, amount: Money, note?: string) => !amount.isZero() && lines.push({ code, label, kind: 'DEDUCTION', amount: amount.toString(), note });

  // 1. Basic pay & fixed allowances (prorated for a partial month), or daily wage × days.
  const employed = Math.min(i.employedWorkdays ?? i.workdays, i.workdays);
  const prorata = i.frequency === 'MONTHLY' && employed < i.workdays && i.workdays > 0;
  let fixedTotal = Money.zero();
  let basic = Money.zero();
  if (i.frequency === 'WEEKLY') {
    const daily = m(i.dailyWage ?? 0);
    basic = roundRp(daily.times(i.attendance.present));
    fixedTotal = basic;
    earn('UPAH_HARIAN', 'Upah harian', basic, `${i.attendance.present} hari × ${roundRp(daily).toString()}`);
    if (!i.dailyWage) warnings.push('Upah harian belum diisi.');
  } else {
    for (const c of i.fixed) {
      const full = m(c.amount);
      const amt = prorata ? roundRp(full.times(employed).dividedBy(i.workdays)) : roundRp(full);
      if (c.code === 'POKOK') basic = amt;
      fixedTotal = fixedTotal.plus(amt);
      earn(c.code, c.label, amt, prorata ? `prorata ${employed}/${i.workdays} hari kerja` : undefined);
    }
    if (prorata) warnings.push(`Prorata ${employed} dari ${i.workdays} hari kerja.`);
  }

  // 2. Per-day allowances.
  let perDayTotal = Money.zero();
  for (const c of i.perDay) {
    const amt = roundRp(m(c.perDay).times(i.attendance.present));
    perDayTotal = perDayTotal.plus(amt);
    earn(c.code, c.label, amt, `${i.attendance.present} hari`);
  }

  // 3. Overtime (PP 35/2021) on the fixed wage (monthly equivalent for daily workers).
  const fullFixed = i.frequency === 'WEEKLY' ? m(i.dailyWage ?? 0).times(t.overtime.dailyToMonthly[i.rules.workWeek]) : Money.sum(i.fixed.map((c) => m(c.amount)));
  const ot = overtimePay(overtimeBase(fullFixed, 0, t), i.attendance.overtime, i.rules.workWeek, t);
  earn('LEMBUR', 'Lembur', ot.amount, ot.hours ? `${ot.hours} jam` : undefined);

  // 4. Attendance deductions (reduce gross).
  const absentCut = i.frequency === 'MONTHLY' && i.rules.absentDivisor > 0 ? roundRp(basic.times(i.attendance.absent).dividedBy(i.rules.absentDivisor)) : Money.zero();
  const lateCut = roundRp(m(i.rules.latePerMinute).times(i.attendance.lateMinutes));
  deduct('ALPA', `Alpa ${i.attendance.absent} hari`, absentCut, `${i.attendance.absent} × 1/${i.rules.absentDivisor} × pokok`);
  deduct('TELAT', `Telat ${i.attendance.lateMinutes} menit`, lateCut);

  // 5. One-off adjustments.
  let adjTaxable = Money.zero();
  let adjTotal = Money.zero();
  for (const a of i.adjustments ?? []) {
    const amt = roundRp(m(a.amount));
    adjTotal = adjTotal.plus(amt);
    if (a.taxable) adjTaxable = adjTaxable.plus(amt);
    if (amt.isNegative()) deduct(a.code, a.label, Money.zero().minus(amt));
    else earn(a.code, a.label, amt);
  }

  const earnings = fixedTotal.plus(perDayTotal).plus(ot.amount).minus(absentCut).minus(lateCut);

  // 6. BPJS on the wage base.
  const charge = i.bpjs.charge ?? true;
  const wageBase = i.bpjs.wageBase !== undefined ? m(i.bpjs.wageBase) : i.frequency === 'WEEKLY' ? fullFixed : fixedTotal;
  const b = charge ? bpjs(wageBase, i.bpjs.enrol ?? FULL_ENROLMENT, i.bpjs.risk ?? 'SANGAT_RENDAH', t) : null;
  if (b) {
    deduct('BPJS_KES', 'BPJS Kesehatan', b.employee.kesehatan, `${t.bpjs.kesehatan.employee}%`);
    deduct('BPJS_JHT', 'BPJS TK · JHT', b.employee.jht, `${t.bpjs.jht.employee}%`);
    deduct('BPJS_JP', 'BPJS TK · JP', b.employee.jp, `${t.bpjs.jp.employee}%`);
    for (const [code, label, amt] of [['ER_KES', 'BPJS Kesehatan perusahaan', b.employer.kesehatan], ['ER_JHT', 'JHT perusahaan', b.employer.jht], ['ER_JKK', 'JKK', b.employer.jkk], ['ER_JKM', 'JKM', b.employer.jkm], ['ER_JP', 'JP perusahaan', b.employer.jp]] as const) {
      if (!amt.isZero()) lines.push({ code, label, kind: 'EMPLOYER', amount: amt.toString() });
    }
  }
  const taxableBenefit = b?.taxableBenefit ?? Money.zero();
  const pension = b?.pensionContribution ?? Money.zero();

  // 7. PPh 21.
  const baseTaxable = earnings.plus(adjTaxable).plus(taxableBenefit);
  const cat = terCategory(i.tax.ptkp);
  let pph = Money.zero();
  let rate: number | null = null;
  let allowance = Money.zero();
  if (i.annual) {
    const run = (extra: Money) => pph21Annual({ grossYear: m(i.annual!.grossBefore).plus(baseTaxable).plus(extra), pensionContribYear: m(i.annual!.pensionBefore).plus(pension), months: i.annual!.months, ptkp: i.tax.ptkp, withheld: i.annual!.withheldBefore, priorNeto: i.annual!.priorNeto, priorWithheld: i.annual!.priorWithheld }, t);
    if (i.tax.method === 'GROSS_UP') {
      // Allowance = tax due on (base + allowance); iterate to the fixed point.
      let a = Money.zero();
      for (let k = 0; k < 30; k++) {
        const due = run(a).due;
        const next = due.isNegative() ? Money.zero() : due;
        if (next.equals(a)) break;
        a = next;
      }
      allowance = a;
    }
    pph = run(allowance).due;
  } else if (i.frequency === 'WEEKLY') {
    const days = Math.max(1, i.attendance.present);
    const perDayGross = baseTaxable.dividedBy(days);
    const d = pph21Daily(Array.from({ length: i.attendance.present }, () => perDayGross), t);
    pph = d.tax;
    rate = d.perDay[0]?.rate ?? 0;
    if (i.tax.method === 'GROSS_UP') allowance = pph;
  } else if (i.tax.method === 'GROSS_UP') {
    const g = grossUpTer(baseTaxable, cat, t);
    allowance = g.allowance;
    pph = g.allowance;
    rate = g.rate;
  } else {
    const r = pph21Ter(baseTaxable, cat, t);
    pph = r.tax;
    rate = r.rate;
  }
  if (i.tax.hasNpwp === false && t.noNpwpSurcharge > 0 && pph.greaterThan(0)) pph = roundRp(pph.percent(100 + t.noNpwpSurcharge));
  earn('TUNJ_PPH21', 'Tunjangan PPh 21', allowance, 'gross-up');
  if (pph.isNegative()) earn('PPH21_LEBIH', 'Pengembalian PPh 21', Money.zero().minus(pph), 'lebih bayar setahun');
  else deduct('PPH21', 'PPh 21', pph, rate === null ? 'hitungan setahun (Pasal 17)' : rate < 0 ? 'Pasal 17 harian' : `TER ${i.frequency === 'WEEKLY' ? 'harian' : cat} ${String(rate).replace('.', ',')}%`);

  // 8. Net before instalments, then instalments within the floor (PY-R05).
  const employeeBpjs = b?.employee.total ?? Money.zero();
  const gross = earnings.plus(adjTotal).plus(allowance);
  let net = gross.minus(employeeBpjs).minus(pph);
  const floor = roundRp(gross.percent(i.rules.netFloorPct));
  const deferred: Payslip['deferred'] = [];
  let instalments = Money.zero();
  for (const inst of i.installments ?? []) {
    const want = roundRp(m(inst.amount));
    const room = net.minus(floor);
    const take = room.isNegative() ? Money.zero() : want.greaterThan(room.raw.toString()) ? room : want;
    if (!take.isZero()) deduct(`CICIL:${inst.ref}`, inst.label, take);
    const rest = want.minus(take);
    if (!rest.isZero()) {
      deferred.push({ ref: inst.ref, label: inst.label, amount: rest.toString() });
      warnings.push(`${inst.label}: ${rest.format()} ditunda ke siklus berikutnya (batas gaji bersih ${i.rules.netFloorPct}%).`);
    }
    net = net.minus(take);
    instalments = instalments.plus(take);
  }
  if (net.isNegative()) warnings.push('Gaji bersih negatif.');

  const deductions = gross.minus(net);
  const employerBpjs = b?.employer.total ?? Money.zero();
  return {
    lines,
    earnings: earnings.toString(),
    taxableGross: baseTaxable.plus(allowance).toString(),
    pph21: pph.toString(),
    pph21Rate: rate,
    taxAllowance: allowance.toString(),
    bpjsEmployee: employeeBpjs.toString(),
    bpjsEmployer: employerBpjs.toString(),
    pensionContribution: pension.toString(),
    deductions: deductions.toString(),
    net: net.toString(),
    employerCost: gross.plus(employerBpjs).toString(),
    deferred,
    warnings,
  };
}
