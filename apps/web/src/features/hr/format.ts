/** Indonesian formatting used across HRD & Absensi pages. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const MONTHS_LONG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const DAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

const parts = (iso: string) => ({ y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)), d: Number(iso.slice(8, 10)) });

/** 30 Nov 2026 (year left out when it is the current one and `short`). */
export function fmtDate(iso: string | null | undefined, opts: { short?: boolean; today?: string } = {}): string {
  if (!iso) return '—';
  const { y, m, d } = parts(iso);
  const sameYear = opts.today ? opts.today.slice(0, 4) === iso.slice(0, 4) : false;
  return opts.short && sameYear ? `${d} ${MONTHS[m - 1]}` : `${d} ${MONTHS[m - 1]} ${y}`;
}
export const monthName = (m: number, long = true) => (long ? MONTHS_LONG : MONTHS)[m - 1]!;
/** 0 = Senin. */
export const dayName = (w: number) => DAYS[w]!;

export function tenureLabel(months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y === 0) return `${m} bln`;
  return m ? `${y} thn ${m} bln` : `${y} thn`;
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

/** Stable soft colour for an avatar from a name. */
const AVATAR = ['#C6EA1E', '#D9DCE4', '#F2B93B66', '#2F6FE433', '#A162074D', '#6447B533'];
export function avatarColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR[h % AVATAR.length]!;
}

export const fmtNumber = (n: number, digits = 0) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n);
