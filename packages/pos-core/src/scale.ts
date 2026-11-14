/**
 * Weighed items (spec m7c C7/C8): EAN-13 weighed-item barcodes and serial scale readings.
 */

export type WeighedBarcodeConfig = { prefix: string; pluLength: number; value: 'WEIGHT' | 'PRICE'; decimals: number };
export type WeighedBarcode = { plu: string; kind: 'WEIGHT' | 'PRICE'; value: number };

/** EAN-13 check digit of the first 12 digits. */
export function ean13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

/**
 * `2 PPPPP VVVVV C`: prefix, PLU, value (grams or rupiah), check digit (POS-R25). Not a weighed
 * barcode → null; a weighed one with a wrong check digit → throws (never guess a weight).
 */
export function parseWeighedBarcode(code: string, cfg: WeighedBarcodeConfig): WeighedBarcode | null {
  if (!/^\d{13}$/.test(code) || !code.startsWith(cfg.prefix)) return null;
  if (ean13CheckDigit(code.slice(0, 12)) !== Number(code[12])) throw new Error('Barcode timbang rusak (digit kontrol salah) — scan ulang atau timbang di kasir');
  const plu = code.slice(cfg.prefix.length, cfg.prefix.length + cfg.pluLength);
  const raw = code.slice(cfg.prefix.length + cfg.pluLength, 12);
  if (!raw.length) return null;
  const value = Number(raw) / (cfg.value === 'WEIGHT' ? 10 ** cfg.decimals : 1);
  return { plu, kind: cfg.value, value };
}

/** Quantity in KG for a weighed barcode (price labels: price ÷ price per kg, 3 decimals). */
export function weighedQty(b: WeighedBarcode, pricePerKg: number): number {
  if (b.kind === 'WEIGHT') return Math.round(b.value * 1000) / 1000;
  if (!(pricePerKg > 0)) throw new Error('Harga per kg belum ada');
  return Math.round((b.value / pricePerKg) * 1000) / 1000;
}

export type ScaleReading = { kg: number; stable: boolean };

/**
 * One line from a serial scale. Common outputs: `ST,GS,+  1.250kg`, `US,NT,+0001.25 kg`,
 * `  1250 g`, `W: 1.250`. `US` (unstable) or a trailing `?` → not stable.
 */
export function parseScaleLine(line: string): ScaleReading | null {
  const t = line.trim();
  const m = /([+-]?\s*\d+(?:[.,]\d+)?)\s*(kg|g)?\s*\??\s*$/i.exec(t);
  if (!m) return null;
  let kg = Number(m[1]!.replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(kg)) return null;
  if ((m[2] ?? '').toLowerCase() === 'g') kg /= 1000;
  const unstable = /^US\b/i.test(t) || t.endsWith('?') || /\bMOTION\b/i.test(t);
  return { kg: Math.round(kg * 1000) / 1000, stable: !unstable && kg >= 0 };
}
