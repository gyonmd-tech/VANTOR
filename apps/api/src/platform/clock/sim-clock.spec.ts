import { describe, expect, it } from 'vitest';
import { clock } from '@vantor/domain-kit';
import { applySimDate, installSimClock, parseSimDate, simClockMiddleware } from './sim-clock.js';
import { AppConfig } from '../../config.js';

const run = (enabled: boolean, header: string | null, perms: string[]) =>
  new Promise<string>((resolve) => {
    installSimClock();
    const req = { header: (n: string) => (n === 'x-sim-date' ? header : undefined) } as never;
    simClockMiddleware(enabled)(req, {} as never, () => {
      applySimDate(new Set(perms));
      resolve(clock.today());
    });
  });

describe('jam simulasi (ADR-030)', () => {
  it('mengurai tanggal & waktu, menolak yang lain', () => {
    expect(parseSimDate('2026-03-12')?.toISOString()).toBe('2026-03-12T03:00:00.000Z');
    expect(parseSimDate('2026-03-12T21:30:00+07:00')?.toISOString()).toBe('2026-03-12T14:30:00.000Z');
    expect(parseSimDate('12/03/2026')).toBeNull();
    expect(parseSimDate('2026-13-45')).toBeNull();
    expect(parseSimDate(null)).toBeNull();
  });

  it('hanya berlaku bila aktif DAN pengguna punya izin', async () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    expect(await run(true, '2026-03-12', ['core.sim.clock'])).toBe('2026-03-12');
    expect(await run(true, '2026-03-12', ['core.system.view'])).toBe(today);
    expect(await run(false, '2026-03-12', ['core.sim.clock'])).toBe(today);
    expect(await run(true, null, ['core.sim.clock'])).toBe(today);
  });

  it('tidak pernah aktif di produksi', () => {
    const base = { DATABASE_URL: 'postgresql://x', SIMULATION_ENABLED: 'true' };
    expect(new AppConfig({ ...base, NODE_ENV: 'production' }).simulationEnabled).toBe(false);
    expect(new AppConfig({ ...base, NODE_ENV: 'development' }).simulationEnabled).toBe(true);
    expect(new AppConfig({ DATABASE_URL: 'postgresql://x', NODE_ENV: 'development' }).simulationEnabled).toBe(false);
  });
});
