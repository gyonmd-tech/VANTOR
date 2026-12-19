/**
 * `node --import ./scripts/demo-date-shim.mjs …` — pins this process's Date to DEMO_TODAY at the
 * real Jakarta time of day. Used only to seed data for the public demo (public-demo-prepare.mjs),
 * never by the API (which uses the business clock, ADR-030).
 */
const today = process.env.DEMO_TODAY;
if (!/^\d{4}-\d{2}-\d{2}$/.test(today ?? '')) throw new Error('DEMO_TODAY (YYYY-MM-DD) wajib diisi');
const Real = Date;
const start = Real.parse(`${today}T00:00:00+07:00`);
const DAY = 86_400_000;
const WIB = 7 * 3_600_000;
const now = () => start + ((((Real.now() + WIB) % DAY) + DAY) % DAY);
function DemoDate(...args) {
  if (!new.target) return new Real(now()).toString();
  return Reflect.construct(Real, args.length ? args : [now()], new.target);
}
DemoDate.prototype = Real.prototype;
DemoDate.now = now;
DemoDate.parse = Real.parse;
DemoDate.UTC = Real.UTC;
Object.setPrototypeOf(DemoDate, Real);
globalThis.Date = DemoDate;
