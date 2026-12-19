import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';
import { setClockSource } from '@vantor/domain-kit';

/** Permission that lets an account (the simulator) move the business clock (ADR-030). */
export const SIM_CLOCK_PERMISSION = 'core.sim.clock';
export const SIM_DATE_HEADER = 'x-sim-date';

type Store = { requested: string | null; at: Date | null };
const als = new AsyncLocalStorage<Store>();

/** `YYYY-MM-DD` → 10:00 WIB that day; an ISO timestamp with offset as is; anything else → null. */
export function parseSimDate(v: string | null | undefined): Date | null {
  if (!v) return null;
  const s = v.trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T10:00:00+07:00`) : /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/.test(s) ? new Date(s) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

/** Every request runs inside its own store; the header is only remembered when simulation is on. */
export function simClockMiddleware(enabled: boolean) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const h = enabled ? req.header(SIM_DATE_HEADER) ?? null : null;
    als.run({ requested: h, at: null }, next);
  };
}

/** True when this request asked for a simulated date (and simulation is on). */
export function simDateRequested(): boolean {
  return !!als.getStore()?.requested;
}

/** Called by the auth guard once the actor is known: only the simulator account gets the date. */
export function applySimDate(permissions: ReadonlySet<string>): void {
  const store = als.getStore();
  if (!store?.requested || !permissions.has(SIM_CLOCK_PERMISSION)) return;
  store.at = parseSimDate(store.requested);
}

/**
 * Run background work (an outbox handler) at the business time of the event that caused it, so a
 * reaction to a back-dated document is dated like its cause (ADR-030 §2).
 */
export function runAtBusinessTime<T>(at: Date | null, fn: () => Promise<T>): Promise<T> {
  return als.run({ requested: null, at }, fn);
}

/**
 * The business clock answers the simulated date inside such a request, the wall clock otherwise.
 * `wall` replaces the wall clock (the public demo pins the business date, see platform/demo).
 */
export function installSimClock(wall: () => Date = () => new Date()): void {
  setClockSource(() => als.getStore()?.at ?? wall());
}
