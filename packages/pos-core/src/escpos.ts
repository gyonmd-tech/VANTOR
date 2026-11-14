import { columnsFor, twoColumns, wrap, type ReceiptDoc } from './receipt-doc.js';

/**
 * ReceiptDoc → ESC/POS bytes (ADR-029 §2) for common 58/80 mm thermal printers: init, alignment,
 * bold, double size, native QR (GS ( k), cut (GS V) and the cash-drawer pulse (ESC p).
 */
const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

/** Printers speak a single-byte code page: keep ASCII, fold accents, replace the rest. */
export function toAscii(text: string): number[] {
  const folded = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[≤]/g, '<=')
    .replace(/[≥]/g, '>=')
    .replace(/[–—]/g, '-')
    .replace(/[·•]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"');
  return Array.from(folded, (c) => {
    const code = c.charCodeAt(0);
    return code >= 0x20 && code < 0x7f ? code : 0x3f;
  });
}

/** Cash-drawer pulse on pin 2 (works through the printer's RJ-11 port). */
export const DRAWER_KICK = [ESC, 0x70, 0x00, 0x19, 0xfa];

function qr(data: string): number[] {
  const bytes = toAscii(data);
  const len = bytes.length + 3;
  return [
    GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00, // model 2
    GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x06, // module size 6
    GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31, // error correction M
    GS, 0x28, 0x6b, len & 0xff, (len >> 8) & 0xff, 0x31, 0x50, 0x30, ...bytes, // store
    GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30, // print
  ];
}

export function encodeEscPos(doc: ReceiptDoc, opts: { cut: boolean; drawer: boolean }): Uint8Array {
  const cols = columnsFor(doc.width);
  const out: number[] = [ESC, 0x40];
  const align = (a: 'left' | 'center' | 'right') => out.push(ESC, 0x61, a === 'center' ? 1 : a === 'right' ? 2 : 0);
  const style = (bold: boolean, big: boolean) => out.push(ESC, 0x45, bold ? 1 : 0, GS, 0x21, big ? 0x11 : 0x00);
  const line = (text: string) => out.push(...toAscii(text), LF);
  for (const b of doc.blocks) {
    switch (b.t) {
      case 'text': {
        align(b.align ?? 'left');
        style(!!b.bold, !!b.big);
        for (const l of wrap(b.text, b.big ? Math.floor(cols / 2) : cols)) line(l);
        style(false, false);
        break;
      }
      case 'row':
        align('left');
        style(!!b.bold, false);
        line(twoColumns(b.left, b.right, cols));
        style(false, false);
        break;
      case 'rule':
        align('left');
        line((b.char ?? '-').repeat(cols));
        break;
      case 'qr':
        align('center');
        out.push(...qr(b.data), LF);
        align('left');
        break;
      case 'feed':
        for (let i = 0; i < b.lines; i++) out.push(LF);
        break;
    }
  }
  if (opts.cut) out.push(LF, LF, LF, GS, 0x56, 0x42, 0x00);
  if (opts.drawer) out.push(...DRAWER_KICK);
  return Uint8Array.from(out);
}
