import { describe, expect, it } from 'vitest';
import { statusForDomainCode } from './http/problem-details.filter.js';
import { collectPermissions } from './permissions/permission-registry.js';
import { LoginThrottle } from '../modules/core/identity/domain/login-throttle.js';
import { ALL_PERMISSIONS } from '../modules/permissions.js';

describe('statusForDomainCode', () => {
  it.each([
    ['CORE_PRODUCT_NOT_FOUND', 404],
    ['CORE_PRODUCT_VERSION_CONFLICT', 409],
    ['CORE_DUPLICATE_PRODUCT_CODE', 409],
    ['AUTH_PERMISSION_FORBIDDEN', 403],
    ['AUTH_UNAUTHENTICATED', 401],
    ['AUTH_RATE_LIMITED', 429],
    ['INV_INSUFFICIENT_STOCK', 422],
  ])('%s → %i', (code, status) => expect(statusForDomainCode(code)).toBe(status));
});

describe('collectPermissions', () => {
  it('rejects malformed and duplicate keys', () => {
    expect(() => collectPermissions([{ key: 'Bad Key', description: '' }])).toThrow(/Invalid/);
    const p = { key: 'core.product.view', description: '' };
    expect(() => collectPermissions([p], [p])).toThrow(/Duplicate/);
  });

  it('registry of the app is valid and contains product permissions', () => {
    expect(ALL_PERMISSIONS.map((p) => p.key)).toContain('core.product.create');
  });
});

describe('LoginThrottle', () => {
  it('blocks after 5 failures within the window and recovers after it', () => {
    let now = 0;
    const t = new LoginThrottle(5, 1000, () => now);
    for (let i = 0; i < 5; i++) t.recordFailure('u|ip');
    expect(t.isBlocked('u|ip')).toBe(true);
    expect(t.isBlocked('other|ip')).toBe(false);
    now = 1001;
    expect(t.isBlocked('u|ip')).toBe(false);
  });

  it('reports attempts left and when a blocked key frees up', () => {
    let now = 0;
    const t = new LoginThrottle(3, 1000, () => now);
    expect(t.attemptsLeft('k')).toBe(3);
    t.recordFailure('k');
    now = 200;
    t.recordFailure('k');
    expect(t.attemptsLeft('k')).toBe(1);
    expect(t.retryAfterMs('k')).toBe(0);
    now = 300;
    t.recordFailure('k');
    expect(t.retryAfterMs('k')).toBe(700); // oldest (t=0) expires at 1000
    now = 1001;
    expect(t.isBlocked('k')).toBe(false);
    expect(t.attemptsLeft('k')).toBe(1);
  });

  it('reset clears failures', () => {
    const t = new LoginThrottle(1);
    t.recordFailure('k');
    t.reset('k');
    expect(t.isBlocked('k')).toBe(false);
  });
});
