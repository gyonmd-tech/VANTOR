import { Money } from '@vantor/domain-kit';
import { TARIFFS_2026, type JkkRisk, type Tariffs } from './tariffs.js';
import { roundRp } from './tax.js';

export type BpjsEnrolment = { kesehatan: boolean; jht: boolean; jkk: boolean; jkm: boolean; jp: boolean };
export const FULL_ENROLMENT: BpjsEnrolment = { kesehatan: true, jht: true, jkk: true, jkm: true, jp: true };

export type BpjsResult = {
  /** Wage used for each program after its cap. */
  base: { kesehatan: Money; jp: Money; other: Money };
  employer: { kesehatan: Money; jht: Money; jkk: Money; jkm: Money; jp: Money; total: Money };
  employee: { kesehatan: Money; jht: Money; jp: Money; total: Money };
  /** Employer premiums that count as taxable income for PPh 21 (Kesehatan, JKK, JKM). */
  taxableBenefit: Money;
  /** Employee JHT + JP — deductible in the annual PPh 21 calculation. */
  pensionContribution: Money;
};

const min = (a: Money, cap: number) => (a.greaterThan(cap) ? Money.of(cap) : a);

/**
 * BPJS contributions for one month on the wage base (basic pay + fixed allowances, not overtime or
 * per-day allowances). Kesehatan and JP are capped at their wage ceilings; JHT, JKK and JKM are not.
 */
export function bpjs(wage: Money | string | number, enrol: BpjsEnrolment = FULL_ENROLMENT, risk: JkkRisk = 'SANGAT_RENDAH', t: Tariffs = TARIFFS_2026): BpjsResult {
  const w = Money.of(wage instanceof Money ? wage : wage);
  const kesBase = min(w, t.bpjs.kesehatan.wageCap);
  const jpBase = min(w, t.bpjs.jp.wageCap);
  const p = (on: boolean, base: Money, rate: number) => (on ? roundRp(base.percent(rate)) : Money.zero());
  const employer = {
    kesehatan: p(enrol.kesehatan, kesBase, t.bpjs.kesehatan.employer),
    jht: p(enrol.jht, w, t.bpjs.jht.employer),
    jkk: p(enrol.jkk, w, t.bpjs.jkk[risk]),
    jkm: p(enrol.jkm, w, t.bpjs.jkm.employer),
    jp: p(enrol.jp, jpBase, t.bpjs.jp.employer),
  };
  const employee = {
    kesehatan: p(enrol.kesehatan, kesBase, t.bpjs.kesehatan.employee),
    jht: p(enrol.jht, w, t.bpjs.jht.employee),
    jp: p(enrol.jp, jpBase, t.bpjs.jp.employee),
  };
  const eTotal = Money.sum(Object.values(employer));
  const wTotal = Money.sum(Object.values(employee));
  return {
    base: { kesehatan: kesBase, jp: jpBase, other: w },
    employer: { ...employer, total: eTotal },
    employee: { ...employee, total: wTotal },
    taxableBenefit: employer.kesehatan.plus(employer.jkk).plus(employer.jkm),
    pensionContribution: employee.jht.plus(employee.jp),
  };
}
