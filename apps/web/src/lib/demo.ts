/**
 * Public demo (docs/portfolio/demo-online.md). Set at build time on the demo deployment only:
 *   NEXT_PUBLIC_DEMO_TODAY     last simulated day; the browser's "today" is pinned to it (time of day stays real)
 *   NEXT_PUBLIC_DEMO_PASSWORD  shared password of the demo accounts (shown on the sign-in page)
 */
export const DEMO_TODAY = /^\d{4}-\d{2}-\d{2}$/.test(process.env.NEXT_PUBLIC_DEMO_TODAY ?? '') ? process.env.NEXT_PUBLIC_DEMO_TODAY! : null;
export const DEMO_PASSWORD = process.env.NEXT_PUBLIC_DEMO_PASSWORD ?? null;
export const isDemo = DEMO_TODAY !== null;

export type DemoAccount = { username: string; role: string; tryThis: string; landing?: string };

/** Accounts offered on the sign-in page; one per area worth showing. */
export const DEMO_ACCOUNTS: DemoAccount[] = [
  { username: 'direktur', role: 'Direktur', tryThis: 'Dasbor, analitik, Kantor 3D, HRD & penggajian' },
  { username: 'manajer.ops', role: 'Manajer Operasional', tryThis: 'Approval, stok, transfer gudang' },
  { username: 'kepala.gudang', role: 'Kepala Gudang', tryThis: 'Stok per batch, opname, penerimaan' },
  { username: 'staf.purchasing', role: 'Staff Purchasing', tryThis: 'Permintaan & purchase order' },
  { username: 'admin.sales', role: 'Admin Sales', tryThis: 'Sales order, faktur, piutang' },
  { username: 'akuntan', role: 'Akuntan', tryThis: 'Jurnal otomatis, laporan keuangan' },
  { username: 'kepala.toko', role: 'Kepala Toko', tryThis: 'Laporan toko, aktivasi terminal kasir' },
  { username: 'sopir.1', role: 'Sopir', tryThis: 'Halaman sopir di HP', landing: '/driver' },
];

/**
 * Inline script (runs before the app) that pins the browser's Date to the demo day at the real
 * Jakarta time of day, so pages that read "today" match the API's demo clock.
 */
export function demoClockScript(today: string): string {
  return `(function(){var R=Date,day=${JSON.stringify(today)};var start=R.parse(day+'T00:00:00+07:00'),D=864e5,W=252e5;
function now(){var t=R.now();return start+(((t+W)%D)+D)%D;}
function V(){var a=Array.prototype.slice.call(arguments);if(!new.target)return new R(now()).toString();return Reflect.construct(R,a.length?a:[now()],new.target);}
V.prototype=R.prototype;V.now=now;V.parse=R.parse;V.UTC=R.UTC;Object.setPrototypeOf(V,R);window.Date=V;})();`;
}
