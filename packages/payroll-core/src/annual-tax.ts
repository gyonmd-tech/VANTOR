import { Money } from '@vantor/domain-kit';
import {
  ptkpAmount,
  PTKP_STATUSES,
  TARIFFS_2026,
  type PtkpStatus,
  type Tariffs,
} from './tariffs.js';
import { owedAfterPrior, pasal17, roundRp } from './tax.js';
import type { Payslip } from './payslip.js';

/**
 * v0.12.4 — year-end tax: the 1721-A1 form (bukti potong PPh 21 pegawai tetap, PMK 168/2023 Lampiran) built
 * from a year's approved payslips, the BPMP row for one month (Coretax import), and the data-completeness
 * check that gates both (TX-R03). Pure functions; the server supplies the year's payslips.
 *
 * Field numbering follows the 1721-A1 form (format 2024). VERIFY against the latest DJP form before a release.
 */

type Amount = Money | string | number;
const m = (v: Amount) => (v instanceof Money ? v : Money.of(v));

/** Earnings of one payslip split into the 1721-A1 gross lines. The lines always add up to `taxableGross`. */
export type A1Gross = {
  /** 1 Gaji/pensiun (basic pay, daily wage). */
  salary: Money;
  /** 2 Tunjangan PPh (gross-up). */
  taxAllowance: Money;
  /** 3 Tunjangan lainnya, uang lembur dan sebagainya (incl. attendance cuts and taxable adjustments). */
  otherAllowances: Money;
  /** 4 Honorarium dan imbalan lain sejenisnya. */
  honorarium: Money;
  /** 5 Premi asuransi yang dibayar pemberi kerja (employer BPJS Kesehatan, JKK, JKM). */
  insurance: Money;
  /** 6 Natura dan kenikmatan yang dipotong PPh 21. */
  inKind: Money;
  /** 7 Tantiem, bonus, gratifikasi, jasa produksi dan THR. */
  bonusThr: Money;
};

const SALARY = new Set(['POKOK', 'UPAH_HARIAN']);
const BONUS = new Set(['THR', 'BONUS']);
const INSURANCE = new Set(['ER_KES', 'ER_JKK', 'ER_JKM']);

export const emptyA1Gross = (): A1Gross => ({ salary: Money.zero(), taxAllowance: Money.zero(), otherAllowances: Money.zero(), honorarium: Money.zero(), insurance: Money.zero(), inKind: Money.zero(), bonusThr: Money.zero() });

/** Splits one payslip's taxable gross into the 1721-A1 lines; "other" takes the remainder so the sum is exact. */
export function a1Gross(p: Pick<Payslip, 'lines' | 'taxableGross'>): A1Gross {
  const g = emptyA1Gross();
  for (const l of p.lines) {
    const a = m(l.amount);
    if (l.kind === 'EARNING' && SALARY.has(l.code)) g.salary = g.salary.plus(a);
    else if (l.kind === 'EARNING' && l.code === 'TUNJ_PPH21') g.taxAllowance = g.taxAllowance.plus(a);
    else if (l.kind === 'EARNING' && (BONUS.has(l.code) || l.code.startsWith('BONUS'))) g.bonusThr = g.bonusThr.plus(a);
    else if (l.kind === 'EMPLOYER' && INSURANCE.has(l.code)) g.insurance = g.insurance.plus(a);
  }
  g.otherAllowances = m(p.taxableGross).minus(g.salary).minus(g.taxAllowance).minus(g.bonusThr).minus(g.insurance);
  return g;
}

export function addA1Gross(a: A1Gross, b: A1Gross): A1Gross {
  return {
    salary: a.salary.plus(b.salary),
    taxAllowance: a.taxAllowance.plus(b.taxAllowance),
    otherAllowances: a.otherAllowances.plus(b.otherAllowances),
    honorarium: a.honorarium.plus(b.honorarium),
    insurance: a.insurance.plus(b.insurance),
    inKind: a.inKind.plus(b.inKind),
    bonusThr: a.bonusThr.plus(b.bonusThr),
  };
}

/** Income from an earlier employer in the same tax year (from their 1721-A1), R6. */
export type PriorEmployer = { neto: Amount; withheld: Amount };

export type A1Input = {
  /** Sum of `a1Gross` over the year's approved payslips with this employer. */
  gross: A1Gross;
  /** Employee JHT + JP paid in the period. */
  pension: Amount;
  /** Zakat/religious contributions paid through the employer (11); 0 when not used. */
  zakat?: Amount;
  /** Months worked with this employer in the tax period (first and last month included). */
  months: number;
  ptkp: PtkpStatus;
  prior?: PriorEmployer[];
  /** PPh 21 this employer withheld over the whole period, including the final month's settlement. */
  withheld: Amount;
  tariffs?: Tariffs;
};

/** The numbered fields of 1721-A1 section B (rupiah, whole). */
export type A1Form = {
  f1: string; f2: string; f3: string; f4: string; f5: string; f6: string; f7: string;
  /** 8 Jumlah penghasilan bruto. */
  f8: string;
  /** 9 Biaya jabatan. */
  f9: string;
  /** 10 Iuran pensiun / JHT. */
  f10: string;
  /** 11 Zakat/sumbangan keagamaan wajib. */
  f11: string;
  /** 12 Jumlah pengurangan. */
  f12: string;
  /** 13 Penghasilan neto. */
  f13: string;
  /** 14 Penghasilan neto masa sebelumnya (pemberi kerja sebelumnya). */
  f14: string;
  /** 15 Penghasilan neto untuk perhitungan PPh 21. */
  f15: string;
  /** 16 PTKP. */
  f16: string;
  /** 17 PKP setahun (rounded down to thousands). */
  f17: string;
  /** 18 PPh 21 atas PKP setahun. */
  f18: string;
  /** 19 PPh 21 yang telah dipotong masa sebelumnya (pemberi kerja sebelumnya). */
  f19: string;
  /** 20 PPh 21 terutang (18 − 19, never below 0). */
  f20: string;
  /** 21 PPh 21 yang telah dipotong dan dilunasi (this employer). */
  f21: string;
  /** 22 PPh 21 kurang (lebih) dipotong (20 − 21); negative = overpaid. */
  f22: string;
};

const rp = (x: Money) => roundRp(x).toString();

/**
 * The year's tax picture for one employee (PMK 168/2023 Pasal 14): no annualising for someone who joined
 * mid-year from another employer or left — the actual income of the period, plus the earlier employer's neto.
 */
export function form1721A1(i: A1Input): A1Form {
  const t = i.tariffs ?? TARIFFS_2026;
  const g = i.gross;
  const bruto = g.salary.plus(g.taxAllowance).plus(g.otherAllowances).plus(g.honorarium).plus(g.insurance).plus(g.inKind).plus(g.bonusThr);
  const bjCap = Math.min(t.biayaJabatan.maxYear, t.biayaJabatan.maxMonth * Math.max(1, i.months));
  const bjRaw = bruto.isNegative() ? Money.zero() : bruto.percent(t.biayaJabatan.rate);
  const bj = roundRp(Money.of(Math.min(bjRaw.raw.toNumber(), bjCap)));
  const pension = m(i.pension);
  const zakat = m(i.zakat ?? 0);
  const deductions = bj.plus(pension).plus(zakat);
  const neto = bruto.minus(deductions);
  const priorNeto = Money.sum((i.prior ?? []).map((p) => m(p.neto)));
  const priorTax = Money.sum((i.prior ?? []).map((p) => m(p.withheld)));
  const netoYear = neto.plus(priorNeto);
  const ptkp = Money.of(ptkpAmount(i.ptkp, t));
  const raw = netoYear.minus(ptkp);
  const pkp = raw.isNegative() ? Money.zero() : Money.of(raw.raw.dividedBy(1000).floor().times(1000));
  const taxYear = pasal17(pkp, t);
  const owed = owedAfterPrior(taxYear, priorTax);
  const withheld = m(i.withheld);
  return {
    f1: rp(g.salary), f2: rp(g.taxAllowance), f3: rp(g.otherAllowances), f4: rp(g.honorarium), f5: rp(g.insurance), f6: rp(g.inKind), f7: rp(g.bonusThr),
    f8: rp(bruto),
    f9: rp(bj),
    f10: rp(pension),
    f11: rp(zakat),
    f12: rp(deductions),
    f13: rp(neto),
    f14: rp(priorNeto),
    f15: rp(netoYear),
    f16: rp(ptkp),
    f17: rp(pkp),
    f18: rp(taxYear),
    f19: rp(priorTax),
    f20: rp(owed),
    f21: rp(withheld),
    f22: rp(owed.minus(withheld)),
  };
}

/** Prior employers' totals for the final-month settlement (`PayslipInput.annual`). */
export function priorTotals(prior: PriorEmployer[] | undefined): { neto: Money; withheld: Money } {
  return { neto: Money.sum((prior ?? []).map((p) => m(p.neto))), withheld: Money.sum((prior ?? []).map((p) => m(p.withheld))) };
}

/** Bukti potong numbering: `<prefix><7-digit sequence>`, e.g. `1.1-12.26-0000001`. */
export function slipNumber(prefix: string, seq: number): string {
  if (!Number.isInteger(seq) || seq < 1) throw new Error('Nomor urut bukti potong harus bilangan bulat ≥ 1.');
  return `${prefix}${String(seq).padStart(7, '0')}`;
}

/** Default prefix for a year: `1.1-12.YY-` (masa 1–12, tahun dua digit). */
export const defaultSlipPrefix = (year: number) => `1.1-12.${String(year % 100).padStart(2, '0')}-`;

// ─── TX-R03 data completeness ───

export type TaxIssueCode = 'NIK' | 'PTKP' | 'NITKU' | 'NPWP_PEMOTONG' | 'PENANDATANGAN' | 'TANGGAL_MASUK';
export const TAX_ISSUE_LABEL: Record<TaxIssueCode, string> = {
  NIK: 'NIK belum 16 digit',
  PTKP: 'Status PTKP belum diisi',
  NITKU: 'NITKU cabang belum 22 digit',
  NPWP_PEMOTONG: 'NPWP perusahaan belum 16 digit',
  PENANDATANGAN: 'Penandatangan bukti potong belum diisi',
  TANGGAL_MASUK: 'Tanggal masuk belum diisi',
};

export type TaxIssue = { code: TaxIssueCode; employeeId: string | null; branchId: string | null };

export const isNik = (v: string | null | undefined) => !!v && /^\d{16}$/.test(v);
export const isNitku = (v: string | null | undefined) => !!v && /^\d{22}$/.test(v);

/** Everything that would make Coretax reject the file or the 1721-A1 incomplete. Empty list = ready. */
export function taxIssues(i: {
  withholder: { npwp: string | null; signerName: string | null; signerId: string | null };
  branches: { id: string; nitku: string | null }[];
  employees: { id: string; branchId: string; nik: string | null; ptkp: string | null; joinDate: string | null }[];
}): TaxIssue[] {
  const out: TaxIssue[] = [];
  if (!isNik(i.withholder.npwp)) out.push({ code: 'NPWP_PEMOTONG', employeeId: null, branchId: null });
  if (!i.withholder.signerName?.trim() || !isNik(i.withholder.signerId)) out.push({ code: 'PENANDATANGAN', employeeId: null, branchId: null });
  const used = new Set(i.employees.map((e) => e.branchId));
  for (const b of i.branches) if (used.has(b.id) && !isNitku(b.nitku)) out.push({ code: 'NITKU', employeeId: null, branchId: b.id });
  for (const e of i.employees) {
    if (!isNik(e.nik)) out.push({ code: 'NIK', employeeId: e.id, branchId: e.branchId });
    if (!e.ptkp || !PTKP_STATUSES.includes(e.ptkp as PtkpStatus)) out.push({ code: 'PTKP', employeeId: e.id, branchId: e.branchId });
    if (!e.joinDate) out.push({ code: 'TANGGAL_MASUK', employeeId: e.id, branchId: e.branchId });
  }
  return out;
}

/** Months with this employer in `year`: from the join month (or January) to the leaving month (or December). */
export function monthsInYear(year: number, joinDate: string, leftOn: string | null): { from: number; to: number; months: number } {
  const from = joinDate.slice(0, 4) === String(year) ? Number(joinDate.slice(5, 7)) : 1;
  const to = leftOn && leftOn.slice(0, 4) === String(year) ? Number(leftOn.slice(5, 7)) : 12;
  return { from, to, months: Math.max(1, to - from + 1) };
}

/**
 * Period-over-period change for the reports (R7): flagged when both the % and the rupiah change pass the
 * thresholds (defaults 20% and Rp1 jt).
 */
export function variance(current: Amount, previous: Amount, opts: { pct?: number; minRp?: number } = {}): { diff: string; pct: number | null; flagged: boolean } {
  const c = m(current);
  const p = m(previous);
  const diff = c.minus(p);
  const pct = p.isZero() ? null : Math.round(diff.raw.dividedBy(p.raw).times(1000).toNumber()) / 10;
  const minRp = opts.minRp ?? 1_000_000;
  const flagged = Math.abs(diff.raw.toNumber()) >= minRp && (pct === null || Math.abs(pct) >= (opts.pct ?? 20));
  return { diff: diff.toString(), pct, flagged };
}
