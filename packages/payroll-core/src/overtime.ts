import { Money } from '@vantor/domain-kit';
import { TARIFFS_2026, type Tariffs } from './tariffs.js';
import { roundRp } from './tax.js';

/**
 * Kind of day the overtime was worked (PP 35/2021 Pasal 31):
 * - WORKDAY: a normal working day — 1st hour 1.5×, next hours 2×.
 * - REST_DAY: weekly rest day or public holiday.
 * - SHORT_REST_DAY: a public holiday that falls on the shortest working day of a 6-day week.
 */
export type OvertimeDayKind = 'WORKDAY' | 'REST_DAY' | 'SHORT_REST_DAY';
export type OvertimeDay = { hours: number; kind: OvertimeDayKind };
export type WorkWeek = 5 | 6;

/** Multipliers for each successive hour of one overtime day. */
export function overtimeMultipliers(day: OvertimeDay, workWeek: WorkWeek): number[] {
  const n = Math.max(0, Math.floor(day.hours * 2) / 2);
  const out: number[] = [];
  const whole = Math.ceil(n);
  for (let h = 1; h <= whole; h++) {
    const fraction = h <= n ? 1 : n - (h - 1);
    let m: number;
    if (day.kind === 'WORKDAY') m = h === 1 ? 1.5 : 2;
    else if (day.kind === 'SHORT_REST_DAY') m = h <= 5 ? 2 : h === 6 ? 3 : 4;
    else if (workWeek === 6) m = h <= 7 ? 2 : h === 8 ? 3 : 4;
    else m = h <= 8 ? 2 : h === 9 ? 3 : 4;
    out.push(m * fraction);
  }
  return out;
}

/**
 * The wage overtime is based on: fixed pay (basic + fixed allowances), but at least `minFixedShare`%
 * of the total wage when variable allowances are large (PP 35/2021 Pasal 32).
 */
export function overtimeBase(fixed: Money | number | string, variable: Money | number | string = 0, t: Tariffs = TARIFFS_2026): Money {
  const f = Money.of(fixed instanceof Money ? fixed : fixed);
  const total = f.plus(Money.of(variable instanceof Money ? variable : variable));
  const floor = total.percent(t.overtime.minFixedShare);
  return f.lessThan(floor.raw.toString()) ? floor : f;
}

/** Monthly wage of a daily-paid worker for overtime purposes (×25 for a 6-day week, ×21 for 5). */
export function dailyToMonthly(daily: Money | number | string, workWeek: WorkWeek, t: Tariffs = TARIFFS_2026): Money {
  return Money.of(daily instanceof Money ? daily : daily).times(t.overtime.dailyToMonthly[workWeek]);
}

export type OvertimeResult = { hours: number; paidHours: number; hourly: Money; amount: Money };

/** Overtime pay for a set of days: hourly wage = monthly base ÷ 173, times each hour's multiplier. */
export function overtimePay(monthlyBase: Money | number | string, days: OvertimeDay[], workWeek: WorkWeek = 6, t: Tariffs = TARIFFS_2026): OvertimeResult {
  const hourly = Money.of(monthlyBase instanceof Money ? monthlyBase : monthlyBase).dividedBy(t.overtime.hourlyDivisor);
  let paid = 0;
  let hours = 0;
  for (const d of days) {
    hours += Math.max(0, d.hours);
    paid += overtimeMultipliers(d, workWeek).reduce((a, b) => a + b, 0);
  }
  return { hours, paidHours: paid, hourly, amount: roundRp(hourly.times(paid)) };
}
