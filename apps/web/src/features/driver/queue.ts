'use client';

import type { OfflineOpKind } from '@vantor/contracts';
import { useSyncExternalStore } from 'react';
import { api, ApiError } from '@/lib/api';

/**
 * Offline queue of the driver page (ADR-023, spec m6 D8). Every field action (drop confirmation,
 * collection, expense) is stored in IndexedDB with its `clientOpId` and sent in order; the server is
 * idempotent per id, so re-sending after a lost answer is safe. A 4xx answer means the server will
 * never accept it ("ditolak server"); network errors and 5xx are retried with backoff.
 */
export type QueuedOp = {
  id: string; // clientOpId
  tripId: string;
  stopId: string | null;
  kind: OfflineOpKind;
  path: string;
  body: Record<string, unknown>;
  label: string;
  createdAt: number;
  state: 'PENDING' | 'REJECTED';
  error?: string;
};

const DB = 'vantor-driver';
const STORE = 'ops';
let memory: QueuedOp[] = []; // mirror of the store, for synchronous rendering
let loaded = false;
let flushing = false;
let attempts = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const onApplied = new Set<(op: QueuedOp) => void>();
const emit = () => listeners.forEach((l) => l());

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB tidak tersedia'));
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error ?? new Error('Gagal menyimpan antrean'));
      t.onabort = () => reject(t.error ?? new Error('Gagal menyimpan antrean'));
    });
  } finally {
    db.close();
  }
}

async function load(): Promise<void> {
  if (loaded) return;
  try {
    memory = ((await tx('readonly', (s) => s.getAll())) as QueuedOp[]).sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    memory = []; // private mode without IndexedDB: the queue lives in memory for this page only
  }
  loaded = true;
  emit();
}
async function put(op: QueuedOp): Promise<void> {
  memory = [...memory.filter((o) => o.id !== op.id), op].sort((a, b) => a.createdAt - b.createdAt);
  emit();
  await tx('readwrite', (s) => s.put(op)).catch(() => undefined);
}
async function drop(id: string): Promise<void> {
  memory = memory.filter((o) => o.id !== id);
  emit();
  await tx('readwrite', (s) => s.delete(id)).catch(() => undefined);
}

/** Save an action and try to send it right away. Resolves once it is safely stored. */
export async function enqueue(op: Omit<QueuedOp, 'createdAt' | 'state'>): Promise<void> {
  await load();
  await put({ ...op, createdAt: Date.now(), state: 'PENDING' });
  void flush();
}

export const dismiss = (id: string) => drop(id);

function schedule(): void {
  if (timer) clearTimeout(timer);
  if (!memory.some((o) => o.state === 'PENDING')) return;
  // 5 s, 10 s, 20 s … capped at 60 s.
  timer = setTimeout(() => void flush(), Math.min(60_000, 5_000 * 2 ** Math.min(attempts, 4)));
}

/** Send pending actions in the order they happened; stop at the first one that cannot reach the server. */
export async function flush(): Promise<void> {
  await load();
  if (flushing) return;
  flushing = true;
  emit();
  try {
    for (const op of memory.filter((o) => o.state === 'PENDING')) {
      try {
        await api(op.path, { method: 'POST', body: op.body });
        await drop(op.id);
        attempts = 0;
        onApplied.forEach((f) => f(op));
      } catch (e) {
        const retry = !(e instanceof ApiError) || e.status >= 500 || e.status === 401 || e.status === 408 || e.status === 429;
        if (retry) {
          attempts++;
          break; // keep the order: later actions wait for this one
        }
        await put({ ...op, state: 'REJECTED', error: e.message });
        onApplied.forEach((f) => f(op)); // the trip may have changed on the server: reload it
      }
    }
  } finally {
    flushing = false;
    emit();
    schedule();
  }
}

/** Call once from the driver page: loads the queue, retries when the signal is back. Returns a cleanup. */
export function startQueue(applied: (op: QueuedOp) => void): () => void {
  onApplied.add(applied);
  const online = () => {
    attempts = 0;
    void flush();
  };
  window.addEventListener('online', online);
  void flush();
  return () => {
    onApplied.delete(applied);
    window.removeEventListener('online', online);
    if (timer) clearTimeout(timer);
  };
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const EMPTY: QueuedOp[] = [];
/** The queue as React state. */
export function useQueue(): { ops: QueuedOp[]; pending: number; rejected: QueuedOp[]; sending: boolean } {
  const ops = useSyncExternalStore(subscribe, () => memory, () => EMPTY);
  const sending = useSyncExternalStore(subscribe, () => flushing, () => false);
  return { ops, pending: ops.filter((o) => o.state === 'PENDING').length, rejected: ops.filter((o) => o.state === 'REJECTED'), sending };
}

const subscribeOnline = (l: () => void) => {
  window.addEventListener('online', l);
  window.addEventListener('offline', l);
  return () => {
    window.removeEventListener('online', l);
    window.removeEventListener('offline', l);
  };
};
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}
