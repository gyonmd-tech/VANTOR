'use client';

import type { DisplayKind, DisplaySnapshot } from '@vantor/contracts';
import { useEffect, useRef } from 'react';
import { deviceHeaders, type PosDevice } from '../api';

export const displayChannel = (terminalId: string) => `vantor-pos:${terminalId}`;

/**
 * Customer display feed (spec m7c C4/C5, ADR-029 §3): the same snapshot goes to a second window on
 * this PC (BroadcastChannel, works offline) and, for a paired tablet, to the server (online only).
 */
export function useDisplayFeed(kind: DisplayKind, device: PosDevice, snapshot: DisplaySnapshot) {
  const chan = useRef<BroadcastChannel | null>(null);
  const last = useRef<string>('');
  useEffect(() => {
    if (kind === 'OFF' || typeof BroadcastChannel === 'undefined') return;
    chan.current = new BroadcastChannel(displayChannel(device.terminalId));
    // A display window that opens later asks for the current screen.
    chan.current.onmessage = (m: MessageEvent<{ type: string }>) => {
      if (m.data?.type === 'hello' && last.current) chan.current?.postMessage({ type: 'snapshot', snapshot: JSON.parse(last.current) });
    };
    return () => chan.current?.close();
  }, [kind, device.terminalId]);
  const key = JSON.stringify({ ...snapshot, at: '' });
  useEffect(() => {
    if (kind === 'OFF' || key === last.current) return;
    last.current = JSON.stringify(snapshot);
    chan.current?.postMessage({ type: 'snapshot', snapshot });
    if (kind !== 'PAIRED') return;
    const t = setTimeout(() => {
      void fetch('/api/v1/pos/display/snapshot', { method: 'POST', headers: { 'content-type': 'application/json', ...deviceHeaders(device) }, body: JSON.stringify(snapshot) }).catch(() => undefined);
    }, 300);
    return () => clearTimeout(t);
    // `key` already reflects the snapshot's content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, key]);
}
