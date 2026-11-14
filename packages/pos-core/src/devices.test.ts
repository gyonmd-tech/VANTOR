import { describe, expect, it } from 'vitest';
import { DRAWER_KICK, encodeEscPos, toAscii } from './escpos.js';
import { columnsFor, twoColumns, wrap, type ReceiptDoc } from './receipt-doc.js';
import { ean13CheckDigit, parseScaleLine, parseWeighedBarcode, weighedQty } from './scale.js';
import { controlFlags } from './control.js';

const cfg = { prefix: '2', pluLength: 5, value: 'WEIGHT' as const, decimals: 3 };
const withCheck = (first12: string) => first12 + ean13CheckDigit(first12);

describe('ESC/POS (ADR-029 §2)', () => {
  const doc: ReceiptDoc = { width: 58, blocks: [{ t: 'text', text: 'Toko Uji', align: 'center', bold: true }, { t: 'row', left: 'TOTAL', right: 'Rp 38.295' }, { t: 'qr', data: 'BKS2611000001' }] };
  it('starts with init, ends with cut then the drawer pulse', () => {
    const b = Array.from(encodeEscPos(doc, { cut: true, drawer: true }));
    expect(b.slice(0, 2)).toEqual([0x1b, 0x40]);
    expect(b.slice(-5)).toEqual(DRAWER_KICK);
    expect(b.slice(-9, -5)).toEqual([0x1d, 0x56, 0x42, 0x00]);
    // QR stored with the doc number
    const store = b.findIndex((x, i) => x === 0x1d && b[i + 1] === 0x28 && b[i + 2] === 0x6b && b[i + 6] === 0x50);
    expect(String.fromCharCode(...b.slice(store + 8, store + 8 + 13))).toBe('BKS2611000001');
  });
  it('no cut/drawer when not asked; rows fill the paper width', () => {
    const b = Array.from(encodeEscPos(doc, { cut: false, drawer: false }));
    expect(b.slice(-5)).not.toEqual(DRAWER_KICK);
    expect(twoColumns('TOTAL', 'Rp 38.295', columnsFor(58))).toHaveLength(32);
    expect(wrap('Terima kasih barang dapat ditukar', 12)).toEqual(['Terima kasih', 'barang dapat', 'ditukar']);
    expect(String.fromCharCode(...toAscii('≤ 7 hari · café'))).toBe('<= 7 hari - cafe');
  });
});

describe('weighed barcodes & scale (C7/C8, POS-R25)', () => {
  it('reads PLU and grams; checks the check digit', () => {
    const code = withCheck('201234001250'); // 2 · PLU 01234 · 001250 g
    expect(parseWeighedBarcode(code, cfg)).toEqual({ plu: '01234', kind: 'WEIGHT', value: 1.25 });
    expect(weighedQty(parseWeighedBarcode(code, cfg)!, 18000)).toBe(1.25);
    expect(() => parseWeighedBarcode(code.slice(0, 12) + ((Number(code[12]) + 1) % 10), cfg)).toThrow('digit kontrol');
    expect(parseWeighedBarcode('8992388101015', cfg)).toBeNull();
  });
  it('price labels give quantity = price ÷ price per kg', () => {
    const b = parseWeighedBarcode(withCheck('201234022500'), { ...cfg, value: 'PRICE', decimals: 0 })!;
    expect(b).toEqual({ plu: '01234', kind: 'PRICE', value: 22500 });
    expect(weighedQty(b, 18000)).toBe(1.25);
  });
  it('parses common scale outputs', () => {
    expect(parseScaleLine('ST,GS,+  1.250kg')).toEqual({ kg: 1.25, stable: true });
    expect(parseScaleLine('US,GS,+  1.180kg')).toEqual({ kg: 1.18, stable: false });
    expect(parseScaleLine('  1250 g')).toEqual({ kg: 1.25, stable: true });
    expect(parseScaleLine('W: 0,750')).toEqual({ kg: 0.75, stable: true });
    expect(parseScaleLine('ERR')).toBeNull();
  });
});

describe('control flags (C12)', () => {
  const t = { voidsPerSession: 5, noReceiptPerDay: 3, discountPct: 3, varianceRepeat: 2 };
  it('flags only what passes a threshold', () => {
    expect(controlFlags({ maxVoidsInSession: 5, noReceiptReturns: 3, discountPct: 3, variances7d: 1, manualWeights: 0 }, t)).toEqual([]);
    expect(controlFlags({ maxVoidsInSession: 6, noReceiptReturns: 4, discountPct: 3.5, variances7d: 2, manualWeights: 3 }, t)).toEqual(['VOIDS', 'NO_RECEIPT', 'DISCOUNT', 'VARIANCE', 'MANUAL_WEIGHT']);
    expect(controlFlags({ maxVoidsInSession: 99, noReceiptReturns: 0, discountPct: 0, variances7d: 0, manualWeights: 0 }, { ...t, voidsPerSession: 0 })).toEqual([]);
  });
});
