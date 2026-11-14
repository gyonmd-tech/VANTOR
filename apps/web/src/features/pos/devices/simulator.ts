'use client';

import type { ReceiptDoc } from '@vantor/pos-core';
import { useSyncExternalStore } from 'react';

/**
 * Device simulators (ADR-027 §3): what a printer printed, whether the drawer opened, the weight on
 * the scale and a pending EDC charge — for demos and E2E without hardware.
 */
export type EdcAsk = { amount: string; method: string; resolve: (r: EdcResult) => void } | null;
export type EdcResult = { status: 'APPROVED'; reference: string; card: string } | { status: 'DECLINED' | 'TIMEOUT'; message: string };
type State = { printed: ReceiptDoc[]; drawerOpens: number; drawerOpenAt: number | null; weight: string; stable: boolean; edc: EdcAsk };
let state: State = { printed: [], drawerOpens: 0, drawerOpenAt: null, weight: '0.000', stable: true, edc: null };
const listeners = new Set<() => void>();
const set = (p: Partial<State>) => {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
};

export const simulator = {
  print(doc: ReceiptDoc) {
    set({ printed: [doc, ...state.printed].slice(0, 10) });
  },
  openDrawer() {
    set({ drawerOpens: state.drawerOpens + 1, drawerOpenAt: Date.now() });
  },
  closeDrawer() {
    set({ drawerOpenAt: null });
  },
  setWeight(weight: string, stable = true) {
    set({ weight, stable });
  },
  read(): { kg: number; stable: boolean } {
    return { kg: Number(state.weight) || 0, stable: state.stable };
  },
  charge(amount: string, method: string): Promise<EdcResult> {
    return new Promise((resolve) => set({ edc: { amount, method, resolve } }));
  },
  answer(r: EdcResult) {
    const ask = state.edc;
    set({ edc: null });
    ask?.resolve(r);
  },
  get: () => state,
};

export function useSimulator(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}
