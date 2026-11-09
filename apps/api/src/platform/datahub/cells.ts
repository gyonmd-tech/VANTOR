/**
 * Lenient cell parsing for Indonesian spreadsheets (decisions/staff-engineer/m1b). Pure functions,
 * each returning either a value or an Indonesian error message.
 */

export type Cell<T> = { ok: true; value: T } | { ok: false; error: string };
const ok = <T>(value: T): Cell<T> => ({ ok: true, value });
const fail = <T>(error: string): Cell<T> => ({ ok: false, error });

const TRUE = new Set(['ya', 'y', 'yes', 'true', '1', 'benar', 'aktif']);
const FALSE = new Set(['tidak', 't', 'no', 'n', 'false', '0', 'salah', 'nonaktif', '']);

export function parseBool(raw: string | undefined, label: string, fallback = false): Cell<boolean> {
  const v = (raw ?? '').trim().toLowerCase();
  if (v === '') return ok(fallback);
  if (TRUE.has(v)) return ok(true);
  if (FALSE.has(v)) return ok(false);
  return fail(`${label}: isi "ya" atau "tidak" (sekarang "${raw}")`);
}

/**
 * Decimal with up to `dp` decimals. Accepts "12500", "12500.5", "12500,5", "Rp 12.500", "12.500,50".
 * Rejects ambiguous thousands-only forms like "1,250" (could be 1.25 or 1250).
 */
export function parseDecimal(raw: string | undefined, label: string, dp: number, opts: { required?: boolean; min?: number } = {}): Cell<string | null> {
  let v = (raw ?? '').trim().replace(/^rp\.?\s*/i, '').replace(/\s/g, '');
  if (v === '') return opts.required ? fail(`${label}: wajib diisi`) : ok(null);
  const hasDot = v.includes('.');
  const hasComma = v.includes(',');
  if (hasDot && hasComma) {
    // The last separator is the decimal one: "12.500,50" or "12,500.50".
    v = v.lastIndexOf(',') > v.lastIndexOf('.') ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '');
  } else if (hasComma) {
    if (/^\d{1,3}(,\d{3})+$/.test(v)) return fail(`${label}: "${raw}" ambigu — tulis tanpa pemisah ribuan, contoh 1250 atau 1,25`);
    v = v.replace(',', '.');
  } else if (hasDot && /^\d{1,3}(\.\d{3})+$/.test(v) && dp < 3) {
    v = v.replace(/\./g, ''); // "12.500" in an Indonesian price column means twelve thousand five hundred
  }
  if (!/^-?\d+(\.\d+)?$/.test(v)) return fail(`${label}: "${raw}" bukan angka`);
  const [, frac = ''] = v.split('.');
  if (frac.length > dp) return fail(`${label}: maksimal ${dp} angka desimal`);
  if (opts.min !== undefined && Number(v) < opts.min) return fail(`${label}: minimal ${opts.min}`);
  return ok(v);
}

export function parseInt(raw: string | undefined, label: string, opts: { min?: number; max?: number; fallback?: number } = {}): Cell<number> {
  const v = (raw ?? '').trim();
  if (v === '') return opts.fallback !== undefined ? ok(opts.fallback) : fail(`${label}: wajib diisi`);
  if (!/^\d+$/.test(v)) return fail(`${label}: "${raw}" harus bilangan bulat`);
  const n = Number(v);
  if (opts.min !== undefined && n < opts.min) return fail(`${label}: minimal ${opts.min}`);
  if (opts.max !== undefined && n > opts.max) return fail(`${label}: maksimal ${opts.max}`);
  return ok(n);
}

/** YYYY-MM-DD, DD/MM/YYYY or DD-MM-YYYY (Indonesian order). */
export function parseDate(raw: string | undefined, label: string): Cell<string> {
  const v = (raw ?? '').trim();
  let y: string, m: string, d: string;
  let mt = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
  if (mt) [, y, m, d] = mt as unknown as [string, string, string, string];
  else if ((mt = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(v))) [, d, m, y] = mt as unknown as [string, string, string, string];
  else return fail(`${label}: "${raw}" bukan tanggal (pakai YYYY-MM-DD)`);
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== iso) return fail(`${label}: tanggal ${raw} tidak ada`);
  return ok(iso);
}

/** Collects errors from several cells: `const c = new CellErrors(); const x = c.take(parseBool(...))`. */
export class CellErrors {
  readonly errors: string[] = [];
  take<T>(cell: Cell<T>): T | undefined {
    if (cell.ok) return cell.value;
    this.errors.push(cell.error);
    return undefined;
  }
  require(value: string | undefined, label: string): string {
    const v = (value ?? '').trim();
    if (!v) this.errors.push(`${label}: wajib diisi`);
    return v;
  }
}
