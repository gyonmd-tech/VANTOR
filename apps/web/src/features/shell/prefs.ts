'use client';

import { useSyncExternalStore } from 'react';

/**
 * Per-viewer sidebar preferences (rail mode, opened groups) in localStorage. A convenience only:
 * storage may be unavailable (private mode) and the app works with the defaults.
 */
type NavPrefs = { rail: boolean; open: string[] };
const KEY = 'vantor.nav.v1';
const DEFAULTS: NavPrefs = { rail: false, open: [] };
const EVENT = 'vantor:navprefs';

let cache: { raw: string | null; value: NavPrefs } = { raw: null, value: DEFAULTS };

function read(): NavPrefs {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return DEFAULTS;
  }
  if (raw === cache.raw) return cache.value;
  let value = DEFAULTS;
  try {
    const p = raw ? (JSON.parse(raw) as Partial<NavPrefs>) : {};
    value = { rail: p.rail === true, open: Array.isArray(p.open) ? p.open.filter((x) => typeof x === 'string') : [] };
  } catch {
    /* corrupt value → defaults */
  }
  cache = { raw, value };
  return value;
}

function write(next: NavPrefs) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage blocked: preference lasts for this page only */
    cache = { raw: cache.raw, value: next };
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

export function useNavPrefs() {
  const prefs = useSyncExternalStore(subscribe, read, () => DEFAULTS);
  return {
    prefs,
    setRail: (rail: boolean) => write({ ...read(), rail }),
    toggleGroup: (key: string, isOpen: boolean) => {
      const cur = read();
      const open = isOpen ? [...new Set([...cur.open, key])] : cur.open.filter((k) => k !== key);
      write({ ...cur, open });
    },
  };
}
