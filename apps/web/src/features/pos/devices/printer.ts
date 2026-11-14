'use client';

import type { PrinterKind } from '@vantor/contracts';
import { DRAWER_KICK, encodeEscPos, type ReceiptDoc } from '@vantor/pos-core';
import { simulator } from './simulator';
import { serialPort, serialWrite, usbConnect, usbPaired, usbWrite } from './web-devices';

/**
 * Receipt printer & cash drawer (ADR-027 §1, ADR-029 §2). The receipt is already stored when this
 * runs (POS-R23): a failing printer only means "print through the browser instead".
 */
export type PrinterSettings = { kind: PrinterKind; cut: boolean };
export type PrintOutcome = { printed: boolean; drawer: boolean; error: string | null };

export function needsPairing(kind: PrinterKind): boolean {
  return kind === 'ESCPOS_USB' || kind === 'ESCPOS_SERIAL';
}

export async function printerPaired(kind: PrinterKind): Promise<boolean> {
  if (kind === 'ESCPOS_USB') return usbPaired();
  if (kind === 'ESCPOS_SERIAL') return !!(await serialPort('printer', 9600, false).catch(() => null));
  return true;
}

/** Must run from a click (the browser asks the person to pick the device). */
export async function connectPrinter(kind: PrinterKind): Promise<string> {
  if (kind === 'ESCPOS_USB') return usbConnect();
  if (kind === 'ESCPOS_SERIAL') {
    await serialPort('printer', 9600, true);
    return 'Printer serial';
  }
  return 'Printer browser';
}

async function send(kind: PrinterKind, bytes: Uint8Array): Promise<void> {
  if (kind === 'ESCPOS_USB') return usbWrite(bytes);
  const port = await serialPort('printer', 9600, false);
  if (!port) throw new Error('Printer serial belum dihubungkan');
  return serialWrite(port, bytes);
}

/**
 * Print a receipt; `drawer` asks to open the cash drawer as well (cash payments, POS-R24).
 * `browserPrint` shows the receipt in the print area and opens the browser's print (or kiosk) path.
 */
export async function printReceipt(s: PrinterSettings, doc: ReceiptDoc, opts: { drawer: boolean; browserPrint: (doc: ReceiptDoc) => void }): Promise<PrintOutcome> {
  try {
    switch (s.kind) {
      case 'SIMULATOR':
        simulator.print(doc);
        if (opts.drawer) simulator.openDrawer();
        return { printed: true, drawer: opts.drawer, error: null };
      case 'ESCPOS_USB':
      case 'ESCPOS_SERIAL':
        await send(s.kind, encodeEscPos(doc, { cut: s.cut, drawer: opts.drawer }));
        return { printed: true, drawer: opts.drawer, error: null };
      default:
        opts.browserPrint(doc);
        return { printed: true, drawer: false, error: null };
    }
  } catch (e) {
    return { printed: false, drawer: false, error: e instanceof Error ? e.message : 'Printer tidak merespons' };
  }
}

/** Open the drawer alone (cash moves, a test). Browser printing has no drawer. */
export async function openDrawer(s: PrinterSettings): Promise<boolean> {
  if (s.kind === 'SIMULATOR') {
    simulator.openDrawer();
    return true;
  }
  if (!needsPairing(s.kind)) return false;
  try {
    await send(s.kind, Uint8Array.from(DRAWER_KICK));
    return true;
  } catch {
    return false;
  }
}
