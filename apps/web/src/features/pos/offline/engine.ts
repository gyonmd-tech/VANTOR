'use client';

import { argon2id } from 'hash-wasm';
import {
  rangeDocNo,
  signedApprovalText,
  signedEventText,
  type OfflinePackDto,
  type OverrideKind,
  type PackUser,
  type PosSessionDto,
  type SaleDto,
  type SyncBatchDto,
  type SyncEvent,
  type SyncResultDto,
} from '@vantor/contracts';
import { useSyncExternalStore } from 'react';
import { deviceHeaders, setDevice, type PosDevice } from '../api';

/**
 * The register's offline engine (ADR-025/028): the pack, a local copy of the day & drawer, the queue
 * of signed events and the sync loop. Everything lives in IndexedDB (`vantor-pos`); the signing keys
 * opened with a PIN live in memory only, so a restarted register asks for the PIN again.
 */

type Approval = { approverId: string; kind: OverrideKind; value: string | null; signature: string };
export type Envelope = { payload: string; actorId: string; occurredAt: string; packId: string; signature: string; approval: Approval | null };
export type Queued = { id: string; type: SyncEvent['type']; label: string; createdAt: number; envelope: Envelope };
export type LocalSession = {
  id: string;
  docNo: string | null;
  cashierId: string;
  cashierName: string;
  openedAt: string;
  openingFloat: string;
  /** Cash the drawer should hold when the register went offline (online part of the session). */
  baseCash: string;
  cashNet: number;
  refunds: number;
  drops: number;
  petty: number;
  floatIn: number;
  sales: number;
  salesTotal: number;
};
export type LocalState = {
  day: { id: string; businessDate: string } | null;
  session: LocalSession | null;
  nextNo: number;
  /** Receipts made offline on this device (reprint & offline returns). */
  sales: SaleDto[];
  /** Quantities returned offline per sale line id (on top of what the pack says). */
  returned: Record<string, number>;
  pinFails: number;
  pinLockedUntil: number;
};
export type Snapshot = {
  ready: boolean;
  pack: OfflinePackDto | null;
  state: LocalState;
  queue: Queued[];
  online: boolean;
  syncing: boolean;
  lastSync: number | null;
  lastError: string | null;
  rejected: number;
  /** The person signed in on the register offline (their key is open in memory). */
  signedIn: string | null;
};

const EMPTY: LocalState = { day: null, session: null, nextNo: 0, sales: [], returned: {}, pinFails: 0, pinLockedUntil: 0 };
let snap: Snapshot = { ready: false, pack: null, state: EMPTY, queue: [], online: typeof navigator === 'undefined' ? true : navigator.onLine, syncing: false, lastSync: null, lastError: null, rejected: 0, signedIn: null };
const listeners = new Set<() => void>();
/**
 * Opened signing keys with the pack they came from: a pack refreshed while someone is signed in has
 * new keys, so events keep naming the pack their key belongs to (the server checks that pair).
 */
const keys = new Map<string, { key: CryptoKey; pack: OfflinePackDto }>();
/** A reply from the server is not enough: the browser saying it has no network wins (it is never wrong that way). */
const netUp = () => typeof navigator === 'undefined' || navigator.onLine;
const set = (p: Partial<Snapshot>) => {
  snap = { ...snap, ...p };
  listeners.forEach((l) => l());
};

// ── IndexedDB ──
const DB = 'vantor-pos';
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('kv');
      req.result.createObjectStore('queue', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB tidak tersedia'));
  });
}
async function run<T>(store: 'kv' | 'queue', mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error ?? new Error('Gagal menyimpan'));
      t.onabort = () => reject(t.error ?? new Error('Gagal menyimpan'));
    });
  } finally {
    db.close();
  }
}
const saveState = (s: LocalState) => {
  set({ state: s });
  return run('kv', 'readwrite', (o) => o.put(s, 'state')).catch(() => undefined);
};

// ── Lifecycle ──
let started = false;
let device: PosDevice | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
export async function start(d: PosDevice): Promise<void> {
  device = d;
  if (started) return;
  started = true;
  try {
    const [pack, state, queue] = await Promise.all([run<OfflinePackDto | undefined>('kv', 'readonly', (o) => o.get('pack')), run<LocalState | undefined>('kv', 'readonly', (o) => o.get('state')), run<Queued[]>('queue', 'readonly', (o) => o.getAll())]);
    // A pack of another terminal (re-activated device) is useless.
    const mine = pack && pack.terminal.id === d.terminalId ? pack : null;
    set({ ready: true, pack: mine, state: { ...EMPTY, ...(state ?? {}) }, queue: queue.sort((a, b) => a.createdAt - b.createdAt) });
  } catch {
    set({ ready: true });
  }
  window.addEventListener('online', () => {
    set({ online: true });
    void tick();
  });
  window.addEventListener('offline', () => set({ online: false }));
  timer = setInterval(() => void tick(), 15_000);
  void tick();
}
export function stop(): void {
  if (timer) clearInterval(timer);
  timer = null;
  started = false;
}
let lastPackAt = 0;
async function tick(): Promise<void> {
  if (!device) return;
  if (snap.queue.length) await flush();
  // Fresh prices & PIN material every 15 minutes while online (and right after a sync).
  if (Date.now() - lastPackAt > 15 * 60_000 || !snap.pack) await refreshPack();
}

export function useOffline(): Snapshot {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snap,
    () => snap,
  );
}
export const getSnapshot = () => snap;

/** Hours left before the register locks (POS-R19); null without a pack. */
export function hoursLeft(p: OfflinePackDto | null, now = Date.now()): number | null {
  return p ? Math.max(0, (Date.parse(p.expiresAt) - now) / 3_600_000) : null;
}

// ── Pack ──
export async function refreshPack(): Promise<boolean> {
  if (!device) return false;
  if (!netUp()) {
    set({ online: false });
    return false;
  }
  try {
    const res = await fetch(`/api/v1/pos/offline-pack?queued=${snap.queue.length}`, { headers: deviceHeaders(device), cache: 'no-store' });
    if (res.status === 403) {
      await wipe();
      setDevice(null);
      return false;
    }
    if (!res.ok) return false;
    const pack = (await res.json()) as OfflinePackDto;
    lastPackAt = Date.now();
    await run('kv', 'readwrite', (o) => o.put(pack, 'pack')).catch(() => undefined);
    const active = pack.ranges.find((r) => r.status === 'ACTIVE');
    let state = { ...snap.state, nextNo: Math.max(snap.state.nextNo, active?.startNo ?? 0) };
    // Nothing waiting: the server's view of the day & drawer is the truth again.
    if (snap.queue.length === 0) state = { ...state, ...fromServer(pack), sales: state.sales.filter((s) => Date.parse(s.occurredAt) > Date.now() - 7 * 86_400_000) };
    set({ pack, online: netUp(), lastError: null });
    await saveState(state);
    return true;
  } catch {
    set({ online: false });
    return false;
  }
}
function fromServer(p: OfflinePackDto): Pick<LocalState, 'day' | 'session'> {
  const s: PosSessionDto | undefined = p.sessions[0];
  return {
    day: p.day,
    session: s ? { id: s.id, docNo: s.docNo, cashierId: s.cashier.id, cashierName: s.cashier.fullName, openedAt: s.openedAt, openingFloat: s.openingFloat, baseCash: s.expectedCash, cashNet: 0, refunds: 0, drops: 0, petty: 0, floatIn: 0, sales: s.totals.sales, salesTotal: Number(s.totals.salesTotal) } : null,
  };
}

/** Terminal revoked or re-activated: nothing of the old pack may stay on the device (spec m7b B9). */
export async function wipe(): Promise<void> {
  keys.clear();
  await run('kv', 'readwrite', (o) => o.clear()).catch(() => undefined);
  await run('queue', 'readwrite', (o) => o.clear()).catch(() => undefined);
  set({ pack: null, state: EMPTY, queue: [], signedIn: null });
}

// ── PIN (ADR-028 §7) ──
const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function openKey(u: PackUser, pin: string): Promise<CryptoKey | null> {
  if (!u.pin) return null;
  try {
    const out = await argon2id({ password: pin, salt: b64(u.pin.salt), parallelism: u.pin.p, iterations: u.pin.t, memorySize: u.pin.m, hashLength: u.pin.hashLength, outputType: 'binary' });
    const aes = await crypto.subtle.importKey('raw', new Uint8Array(out), 'AES-GCM', false, ['decrypt']);
    const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(u.pin.iv) }, aes, b64(u.pin.sealed));
    return await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  } catch {
    return null;
  }
}
/** 5 wrong PINs lock the offline sign-in for 15 minutes (same rule as online). */
async function checkPin(u: PackUser, pin: string): Promise<CryptoKey> {
  if (snap.state.pinLockedUntil > Date.now()) throw new Error(`PIN terkunci sampai ${new Date(snap.state.pinLockedUntil).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`);
  const k = await openKey(u, pin);
  if (!k) {
    const fails = snap.state.pinFails + 1;
    await saveState({ ...snap.state, pinFails: fails >= 5 ? 0 : fails, pinLockedUntil: fails >= 5 ? Date.now() + 15 * 60_000 : 0 });
    throw new Error(fails >= 5 ? 'PIN salah 5 kali — terkunci 15 menit' : `PIN salah (sisa ${5 - fails} percobaan)`);
  }
  if (snap.state.pinFails) await saveState({ ...snap.state, pinFails: 0 });
  return k;
}
export async function signIn(userId: string, pin: string): Promise<void> {
  const u = snap.pack?.users.find((x) => x.id === userId && x.canSell);
  if (!u) throw new Error('Kasir tidak ada di paket offline');
  if (!u.pin) throw new Error('Kasir ini belum mengatur PIN (Profil › Keamanan)');
  keys.set(u.id, { key: await checkPin(u, pin), pack: snap.pack! });
  set({ signedIn: u.id });
}
export function signOut(): void {
  if (snap.signedIn) keys.delete(snap.signedIn);
  set({ signedIn: null });
}
const hmac = async (k: CryptoKey, text: string) =>
  Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(text))), (b) => b.toString(16).padStart(2, '0')).join('');

/** The store head types their PIN on the register; the approval is signed once and the key forgotten. */
export async function approve(approverId: string, pin: string, clientId: string, kind: OverrideKind, value: string | null): Promise<Approval> {
  // Same pack as the signed-in cashier's key: the server checks the approval against that pack.
  const pack = (snap.signedIn ? keys.get(snap.signedIn)?.pack : null) ?? snap.pack;
  const u = pack?.users.find((x) => x.id === approverId && x.canOverride);
  if (!u) throw new Error('Penyetuju tidak ada di paket offline');
  const k = await checkPin(u, pin);
  return { approverId, kind, value, signature: await hmac(k, signedApprovalText(clientId, kind, value)) };
}

// ── Queue ──
export async function enqueue(event: SyncEvent, label: string, approval: Approval | null = null): Promise<void> {
  const actorId = snap.signedIn;
  const k = actorId ? keys.get(actorId) : undefined;
  if (!snap.pack || !actorId || !k) throw new Error('Masuk dengan PIN kasir dulu');
  if ((hoursLeft(snap.pack) ?? 0) <= 0) throw new Error('Paket offline kedaluwarsa — sambungkan internet');
  if ((hoursLeft(k.pack) ?? 0) <= 0) {
    signOut();
    throw new Error('Paket offline sudah diperbarui — masuk lagi dengan PIN');
  }
  const payload = JSON.stringify(event);
  const e = { payload, actorId, occurredAt: new Date().toISOString(), packId: k.pack.id };
  const q: Queued = { id: event.clientId, type: event.type, label, createdAt: Date.now(), envelope: { ...e, signature: await hmac(k.key, signedEventText(e)), approval } };
  await run('queue', 'readwrite', (o) => o.put(q)).catch(() => undefined);
  set({ queue: [...snap.queue, q] });
  void flush();
}

let flushing = false;
export async function flush(): Promise<void> {
  if (!device || flushing || snap.queue.length === 0) return;
  if (!netUp()) return set({ online: false });
  flushing = true;
  set({ syncing: true });
  try {
    while (snap.queue.length) {
      const batch = snap.queue.slice(0, 20);
      const res = await fetch('/api/v1/pos/sync', { method: 'POST', headers: { 'content-type': 'application/json', ...deviceHeaders(device) }, body: JSON.stringify({ events: batch.map((q) => q.envelope), queued: snap.queue.length }) });
      if (res.status === 403) {
        // ADR-028 §6: revoked → the queue cannot be accepted anymore; the server logged the attempt.
        await wipe();
        setDevice(null);
        return;
      }
      if (!res.ok) {
        set({ lastError: `Server menolak kiriman (${res.status})`, online: netUp() });
        return;
      }
      const out = (await res.json()) as SyncBatchDto;
      let rejected = 0;
      let stop = false;
      for (const r of out.results as SyncResultDto[]) {
        if (r.status === 'RETRY') {
          stop = true;
          set({ lastError: r.message });
          break;
        }
        if (r.status === 'REJECTED') rejected += 1;
        await run('queue', 'readwrite', (o) => o.delete(r.clientId)).catch(() => undefined);
        set({ queue: snap.queue.filter((q) => q.id !== r.clientId) });
      }
      set({ rejected: snap.rejected + rejected, lastSync: Date.now(), online: netUp(), ...(stop ? {} : { lastError: null }) });
      if (stop) return;
    }
    // Everything is on the server: refresh the pack (new numbers, server's day & drawer).
    lastPackAt = 0;
  } catch {
    set({ online: false });
  } finally {
    flushing = false;
    set({ syncing: false });
  }
}

// ── Local state helpers ──
export async function updateState(fn: (s: LocalState) => LocalState): Promise<void> {
  await saveState(fn(snap.state));
}
/** The next receipt number from the terminal's blocks (POS-R20); null when they are used up. */
export function takeNumber(): string | null {
  const p = snap.pack;
  if (!p) return null;
  const ranges = [...p.ranges].sort((a, b) => a.startNo - b.startNo);
  let n = snap.state.nextNo;
  const r = ranges.find((x) => n <= x.endNo);
  if (!r) return null;
  if (n < r.startNo) n = r.startNo;
  void saveState({ ...snap.state, nextNo: n + 1 });
  snap = { ...snap, state: { ...snap.state, nextNo: n + 1 } };
  return rangeDocNo(r.prefix, n);
}
export function numbersLeft(): number {
  const p = snap.pack;
  if (!p) return 0;
  return p.ranges.reduce((t, r) => t + Math.max(0, r.endNo - Math.max(r.startNo, snap.state.nextNo) + 1), 0);
}
export function expectedCash(s: LocalSession): number {
  return Number(s.baseCash) + s.cashNet - s.refunds - s.drops - s.petty + s.floatIn;
}
export const jakartaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
