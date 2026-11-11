import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { defaultIdentity } from '@vantor/contracts';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';

let app: NestExpressApplication;
let seeded: Awaited<ReturnType<typeof createTestApp>>['seeded'];
type Agent = Awaited<ReturnType<typeof loginAs>>;
let admin: Agent;
let other: Agent & { id: string };

const RUN = Date.now().toString(36).toUpperCase().slice(-6);
const PW = 'Rahasia-Uji-12345';
const send = (a: Agent, method: 'post' | 'put' | 'delete', url: string, body?: object) => a.agent[method](url).set('x-csrf-token', a.csrf).send(body ?? {});
// 1×1 JPEG
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

beforeAll(async () => {
  ({ app, seeded } = await createTestApp());
  admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
  const username = `profil.${RUN.toLowerCase()}`;
  const r = await send(admin, 'post', '/api/v1/users', { username, fullName: `Uji Profil ${RUN}`, password: PW, roleIds: [seeded.roleIds.CASHIER!], branchIds: [seeded.branchByCode['HO']!] }).expect(201);
  other = { ...(await loginAs(app, username, PW)), id: r.body.id as string };
});
afterAll(async () => app?.close());

describe('profile', () => {
  it('new user gets a default identity from their id, with stats and current session', async () => {
    const me = (await other.agent.get('/api/v1/me/profile').expect(200)).body;
    const d = defaultIdentity(other.id);
    expect(me.card).toMatchObject({ id: other.id, motif: d.motif, color: d.color, photoUrl: null, bannerUrl: null, workStatus: 'ON_DUTY' });
    expect(d.color).not.toBe('MALAM');
    expect(me.sessions.some((s: { current: boolean }) => s.current)).toBe(true);
    expect(me.notify).toBeTypeOf('object');
  });

  it('updates profile, appearance and notifications; rejects bad input', async () => {
    const p = (await send(other, 'put', '/api/v1/me/profile', { motto: 'Rapi itu cepat', phone: '0812-3456-7890', skills: ['Opname', 'Excel'], workStatus: 'LEAVE', statusUntil: '2026-12-01' }).expect(200)).body;
    expect(p).toMatchObject({ motto: 'Rapi itu cepat', skills: ['Opname', 'Excel'], card: { workStatus: 'LEAVE', statusUntil: '2026-12-01' } });
    await send(other, 'put', '/api/v1/me/profile', { skills: Array.from({ length: 9 }, (_, i) => `s${i}`) }).expect(400);
    await send(other, 'put', '/api/v1/me/profile', { phone: 'abc' }).expect(400);
    const a = (await send(other, 'put', '/api/v1/me/appearance', { motif: 'KONTUR', color: 'MALAM' }).expect(200)).body;
    expect(a.card).toMatchObject({ motif: 'KONTUR', color: 'MALAM' });
    await send(other, 'put', '/api/v1/me/appearance', { motif: 'NOPE', color: 'MALAM' }).expect(400);
    const n = (await send(other, 'put', '/api/v1/me/notifications', { ...a.notify, [Object.keys(a.notify)[0]!]: false }).expect(200)).body;
    expect(Object.values(n.notify)).toContain(false);
  });

  it('stores a photo, serves it to colleagues with cache headers, and removes it', async () => {
    const r = (await send(other, 'post', '/api/v1/me/photo', { dataUrl: JPEG }).expect(200)).body;
    expect(r.card.photoUrl).toMatch(new RegExp(`/api/v1/users/${other.id}/photo\\?v=1$`));
    const img = await admin.agent.get(`/api/v1/users/${other.id}/photo`).expect(200);
    expect(img.headers['content-type']).toBe('image/jpeg');
    expect(img.headers['cache-control']).toContain('immutable');
    expect(img.headers['x-content-type-options']).toBe('nosniff');
    // content must match the declared type
    await send(other, 'post', '/api/v1/me/banner', { dataUrl: 'data:image/png;base64,' + Buffer.from('not an image at all').toString('base64') }).expect(422);
    const cards = (await admin.agent.get('/api/v1/users/cards').query({ ids: `${other.id},${seeded.adminId}` }).expect(200)).body;
    expect(cards.find((c: { id: string }) => c.id === other.id)).toMatchObject({ photoUrl: r.card.photoUrl, color: 'MALAM' });
    const gone = (await send(other, 'delete', '/api/v1/me/photo').expect(200)).body;
    expect(gone.card.photoUrl).toBeNull();
    await admin.agent.get(`/api/v1/users/${other.id}/photo`).expect(404);
  });

  it('activity lists own audit entries; requires sign-in', async () => {
    const act = (await other.agent.get('/api/v1/me/activity').expect(200)).body;
    expect(Array.isArray(act)).toBe(true);
    const anon = (await import('supertest')).default.agent(app.getHttpServer());
    await anon.get('/api/v1/me/profile').expect(401);
  });
});
