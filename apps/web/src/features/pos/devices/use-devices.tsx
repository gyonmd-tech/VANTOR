'use client';

import type { DeviceProfile, PaymentMethod, SaleDto } from '@vantor/contracts';
import type { ReceiptDoc } from '@vantor/pos-core';
import { useEffect, useState } from 'react';
import { ReceiptView } from '../receipt';
import { connectPrinter, needsPairing, openDrawer, printReceipt, printerPaired } from './printer';

export type DrawerReason = 'SALE' | 'CASH_MOVE' | 'RETURN' | 'TEST';
const CASHY: PaymentMethod[] = ['CASH', 'EXCHANGE'];

/** Did this receipt take or give cash (so the drawer should open)? */
export const touchesCash = (s: SaleDto) => s.payments.some((p) => CASHY.includes(p.method)) || Number(s.changeAmount) > 0;

/**
 * The register's devices for one terminal profile (ADR-029 §1): print a ReceiptDoc to the chosen
 * printer (opening the drawer for cash), fall back to the browser, and pair USB/serial printers.
 * `onDrawer` records every drawer opening (POS-R24).
 */
export function usePosDevices(profile: DeviceProfile, onDrawer: (reason: DrawerReason, ref: string | null) => void) {
  const kind = profile.printer.kind;
  const [printDoc, setPrintDoc] = useState<ReceiptDoc | null>(null);
  const [paired, setPaired] = useState(true);
  useEffect(() => {
    let alive = true;
    if (needsPairing(kind)) void printerPaired(kind).then((p) => alive && setPaired(p));
    return () => {
      alive = false;
    };
  }, [kind]);
  const browserPrint = (doc: ReceiptDoc) => {
    setPrintDoc(doc);
    setTimeout(() => window.print(), 80);
  };
  return {
    profile,
    paired: !needsPairing(kind) || paired,
    printDoc,
    browserPrint,
    async connect(): Promise<string> {
      const name = await connectPrinter(kind);
      setPaired(true);
      return name;
    },
    /** Print a receipt; returns an error text when the printer failed (the receipt is stored anyway). */
    async print(doc: ReceiptDoc, opts: { drawer: DrawerReason | null; ref: string | null }): Promise<string | null> {
      const wantDrawer = !!opts.drawer && profile.printer.drawerOnCash;
      const r = await printReceipt({ kind, cut: profile.printer.cut }, doc, { drawer: wantDrawer, browserPrint });
      if (r.drawer && opts.drawer) onDrawer(opts.drawer, opts.ref);
      return r.error;
    },
    async openDrawer(reason: DrawerReason, ref: string | null): Promise<boolean> {
      const ok = await openDrawer({ kind, cut: profile.printer.cut });
      if (ok) onDrawer(reason, ref);
      return ok;
    },
  };
}
export type PosDevices = ReturnType<typeof usePosDevices>;

/** The hidden print area for the browser path. */
export function PrintArea({ devices }: { devices: PosDevices }) {
  return devices.printDoc ? (
    <div className="hidden print:block">
      <ReceiptView doc={devices.printDoc} />
    </div>
  ) : null;
}
