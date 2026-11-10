/** Indonesian display formats (docs/foundation/07 §5). Input is the API's decimal string. */
export function formatRupiah(value: string): string {
  const [int = '0', frac] = value.replace('-', '').split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const cents = frac && Number(frac) !== 0 ? `,${frac.padEnd(2, '0').slice(0, 2)}` : '';
  return `${value.startsWith('-') ? '-' : ''}Rp ${grouped}${cents}`;
}

const dateFmt = new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' });
export function formatDate(iso: string): string {
  return dateFmt.format(new Date(iso));
}

const dateTimeFmt = new Intl.DateTimeFormat('id-ID', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Jakarta',
});
export function formatDateTime(iso: string | null | undefined): string {
  return iso ? dateTimeFmt.format(new Date(iso)) : '—';
}

/** "5 menit lalu" style relative time for inbox lists. */
export function timeAgo(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'baru saja';
  if (s < 3600) return `${Math.floor(s / 60)} menit lalu`;
  if (s < 86_400) return `${Math.floor(s / 3600)} jam lalu`;
  return `${Math.floor(s / 86_400)} hari lalu`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}

export const formatNumber = (n: number) => new Intl.NumberFormat('id-ID').format(n);

/** Quantity from the API's 4-decimal string: "24.0000" → "24", "2.5000" → "2,5". */
export function formatQty(value: string | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4 }).format(Number(value));
}

/** Short Rupiah for KPI tiles: 10.540.313.400 → "Rp 10,5 M", 355.451.120 → "Rp 355 jt". */
export function formatRupiahShort(value: string): string {
  const n = Number(value);
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  const fmt = (v: number, d: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: d }).format(v);
  if (a >= 1e12) return `${sign}Rp ${fmt(a / 1e12, 1)} T`;
  if (a >= 1e9) return `${sign}Rp ${fmt(a / 1e9, 1)} M`;
  if (a >= 1e6) return `${sign}Rp ${fmt(a / 1e6, a >= 1e8 ? 0 : 1)} jt`;
  return formatRupiah(value);
}
