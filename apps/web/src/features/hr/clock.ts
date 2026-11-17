'use client';

import { useSyncExternalStore } from 'react';

/**
 * Minutes since the epoch, refreshed every 30 s — or null while rendering on the server, so client
 * components never read the clock during Next's prerender (blocking-prerender-current-time).
 */
const subscribe = (cb: () => void) => {
  const t = setInterval(cb, 30_000);
  return () => clearInterval(t);
};
const snap = () => Math.floor(Date.now() / 60_000);
export function useNowMinute(): number | null {
  return useSyncExternalStore(subscribe, snap, () => null);
}
/** Local minutes after midnight for an epoch-minute value. */
export function minuteOfDay(epochMinute: number): number {
  const d = new Date(epochMinute * 60_000);
  return d.getHours() * 60 + d.getMinutes();
}
