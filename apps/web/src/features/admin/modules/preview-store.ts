import { useSyncExternalStore } from 'react';
import type { ModuleId } from '@vantor/contracts';
import { HR_DATA_SOURCE } from '@/features/hr/preview';

/**
 * M10 frontend phase (ADR-039 F9): Administrasi › Modul is simulated in this browser until the
 * backend switch lands (B1, ADR-037). The modules switched off are kept in localStorage so the demo
 * survives a reload; the effect on workspaces and menus comes from `effectivePermissions` in useMe.
 */
const KEY = 'vantor.preview.modules-off';
const listeners = new Set<() => void>();
let cache: string | null = null;

function read(): string {
  if (cache !== null) return cache;
  try {
    cache = localStorage.getItem(KEY) ?? '';
  } catch {
    cache = '';
  }
  return cache;
}

function write(off: ModuleId[]) {
  cache = [...new Set(off)].sort().join(',');
  try {
    if (cache) localStorage.setItem(KEY, cache);
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode: the switch still works for this tab.
  }
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The simulation only runs while HR & Absensi run on sample data. */
export const MODULE_PREVIEW = HR_DATA_SOURCE === 'mock';

/** Comma-joined ids of modules switched off (stable string, so it is a safe snapshot). */
export function useModulesOffKey(): string {
  return useSyncExternalStore(subscribe, () => (MODULE_PREVIEW ? read() : ''), () => '');
}

export const parseOff = (key: string): ModuleId[] => (key ? (key.split(',') as ModuleId[]) : []);

/** Changes made in this tab, newest first (shown as the module's history). */
export const moduleLog: { id: ModuleId; on: boolean; at: string }[] = [];

export function setModules(on: ModuleId[], off: ModuleId[]) {
  const at = new Date().toISOString();
  for (const id of on) moduleLog.unshift({ id, on: true, at });
  for (const id of off) moduleLog.unshift({ id, on: false, at });
  const cur = parseOff(read()).filter((m) => !on.includes(m));
  write([...cur, ...off]);
}
export const resetModules = () => {
  const at = new Date().toISOString();
  for (const id of parseOff(read())) moduleLog.unshift({ id, on: true, at });
  write([]);
};
