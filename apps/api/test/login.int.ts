import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createTestApp } from './helpers.js';

let app: NestExpressApplication;

beforeAll(async () => {
  ({ app } = await createTestApp());
});
afterAll(async () => app?.close());

describe('login feedback (design 12)', () => {
  it('counts down attempts with one generic message, then locks with a retry time', async () => {
    // Unknown username: same answers as a wrong password (no enumeration).
    const username = `tidak.ada.${Date.now().toString(36)}`;
    const attempt = () => request(app.getHttpServer()).post('/api/v1/auth/login').send({ username, password: 'salah-sekali-123' });
    for (const left of [4, 3, 2, 1]) {
      const r = await attempt().expect(422);
      expect(r.body).toMatchObject({ code: 'AUTH_INVALID_CREDENTIALS', meta: { attemptsLeft: left } });
      expect(r.body.detail).toContain(`Sisa ${left} percobaan`);
    }
    const fifth = await attempt().expect(429);
    expect(fifth.body.code).toBe('AUTH_RATE_LIMITED');
    expect(fifth.body.meta.retryAfterSec).toBeGreaterThan(14 * 60);
    expect(fifth.body.meta.retryAfterSec).toBeLessThanOrEqual(15 * 60);
    const after = await attempt().expect(429);
    expect(after.body.meta.retryAfterSec).toBeLessThanOrEqual(fifth.body.meta.retryAfterSec);
  });
});
