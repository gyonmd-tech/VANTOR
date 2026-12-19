import { describe, expect, it } from 'vitest';
import { clock } from '@vantor/domain-kit';
import { AppConfig } from '../../config.js';
import { installSimClock } from '../clock/sim-clock.js';
import { demoGuardMiddleware, demoNow, isBlockedInDemo } from './demo-mode.js';

describe('demo publik', () => {
  it('menutup akun, pengaturan, impor, dan profil; membiarkan alur bisnis', () => {
    expect(isBlockedInDemo('POST', '/auth/change-password')).toBe(true);
    expect(isBlockedInDemo('POST', '/users')).toBe(true);
    expect(isBlockedInDemo('POST', '/users/abc/reset-password')).toBe(true);
    expect(isBlockedInDemo('PATCH', '/roles/abc')).toBe(true);
    expect(isBlockedInDemo('PUT', '/settings/company')).toBe(true);
    expect(isBlockedInDemo('PUT', '/company-modules')).toBe(true);
    expect(isBlockedInDemo('POST', '/data-hub/imports')).toBe(true);
    expect(isBlockedInDemo('PUT', '/me/profile')).toBe(true);
    expect(isBlockedInDemo('POST', '/me/photo')).toBe(true);
    expect(isBlockedInDemo('PUT', '/assistant/settings')).toBe(true);
    expect(isBlockedInDemo('POST', '/assistant/settings/test')).toBe(true);

    expect(isBlockedInDemo('POST', '/auth/login')).toBe(false);
    expect(isBlockedInDemo('POST', '/auth/logout')).toBe(false);
    expect(isBlockedInDemo('GET', '/users')).toBe(false);
    expect(isBlockedInDemo('GET', '/settings/company')).toBe(false);
    expect(isBlockedInDemo('POST', '/pos/sales')).toBe(false);
    expect(isBlockedInDemo('POST', '/purchasing/orders')).toBe(false);
    expect(isBlockedInDemo('PUT', '/me/workspace')).toBe(false);
    expect(isBlockedInDemo('POST', '/assistant/ask')).toBe(false);
  });

  it('menjawab 403 Problem Details untuk rute yang ditutup', () => {
    const mw = demoGuardMiddleware();
    let status = 0;
    let body: { code?: string } = {};
    let passed = false;
    const res = { status: (s: number) => ((status = s), res), type: () => res, json: (b: object) => ((body = b), res) } as never;
    mw({ method: 'POST', path: '/api/v1/users' } as never, res, () => (passed = true));
    expect(passed).toBe(false);
    expect(status).toBe(403);
    expect(body.code).toBe('DEMO_FORBIDDEN');
    mw({ method: 'GET', path: '/api/v1/users' } as never, res, () => (passed = true));
    expect(passed).toBe(true);
  });

  it('memakai tanggal demo dengan jam dinding Jakarta', () => {
    expect(demoNow('2026-01-23', new Date('2026-12-19T02:30:00Z')).toISOString()).toBe('2026-01-23T02:30:00.000Z');
    // 20:00 UTC = 03:00 WIB keesokan harinya → tetap tanggal demo, pukul 03:00 WIB
    expect(demoNow('2026-01-23', new Date('2026-12-19T20:00:00Z')).toISOString()).toBe('2026-01-22T20:00:00.000Z');
    installSimClock(() => demoNow('2026-01-23'));
    expect(clock.today()).toBe('2026-01-23');
    installSimClock();
  });

  it('hanya aktif bila DEMO_MODE=true', () => {
    const base = { DATABASE_URL: 'postgresql://x', DEMO_TODAY: '2026-01-23' };
    expect(new AppConfig({ ...base, DEMO_MODE: 'true' }).demoToday).toBe('2026-01-23');
    expect(new AppConfig(base).demoToday).toBeNull();
    expect(new AppConfig({ ...base, TRUST_PROXY: 'true' }).trustProxy).toBe(true);
    expect(new AppConfig({ ...base, TRUST_PROXY: '2' }).trustProxy).toBe(2);
    expect(new AppConfig(base).trustProxy).toBe('loopback');
  });
});
