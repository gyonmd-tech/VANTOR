import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { ADMIN_PASSWORD, VIEWER, createTestApp, loginAs } from './helpers.js';
import { OutboxService } from '../src/platform/outbox/outbox.service.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';

let app: NestExpressApplication;
let prisma: PrismaService;

beforeAll(async () => {
  ({ app, prisma } = await createTestApp());
  const umum = await prisma.category.findFirstOrThrow({ where: { code: 'UMUM' } });
  product.categoryId = umum.id;
});
afterAll(async () => {
  await app?.close();
});

// Unique per run, so tests never need to wipe the database.
const RUN = Date.now().toString(36).toUpperCase();
const BARCODE = String(Date.now()).slice(-13).padStart(13, '8');
const CODE = `MIE-${RUN}`;
const product = {
  code: CODE.toLowerCase(),
  name: `Mi Goreng Spesial ${RUN}`,
  categoryId: '',
  baseUom: 'PCS',
  barcode: BARCODE,
  retailPrice: '3500',
};

describe('auth', () => {
  it('rejects unauthenticated access with Problem Details', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/products').expect(401);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({ status: 401, code: 'AUTH_UNAUTHENTICATED' });
  });

  it('rejects wrong password without revealing which part is wrong', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: 'admin', password: 'wrong-password' })
      .expect(422);
    expect(res.body.code).toBe('AUTH_INVALID_CREDENTIALS');
  });

  it('returns the current user with permissions', async () => {
    const { agent } = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const me = await agent.get('/api/v1/auth/me').expect(200);
    expect(me.body.roles).toContain('ADMIN');
    expect(me.body.permissions).toContain('core.product.create');
    expect(me.body.branchIds.length).toBeGreaterThanOrEqual(5); // tests add branches
  });

  it('sets an HttpOnly session cookie', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: 'admin', password: ADMIN_PASSWORD })
      .expect(200);
    const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    expect(cookies.find((c) => c.startsWith('sid='))).toMatch(/HttpOnly/i);
  });

  it('logout invalidates the session', async () => {
    const { agent, csrf } = await loginAs(app, 'admin', ADMIN_PASSWORD);
    await agent.post('/api/v1/auth/logout').set('x-csrf-token', csrf).expect(204);
    await agent.get('/api/v1/auth/me').expect(401);
  });
});

describe('products', () => {
  let createdId = '';

  it('creates a product: row + outbox event + audit log in one transaction', async () => {
    const { agent, csrf } = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const res = await agent.post('/api/v1/products').set('x-csrf-token', csrf).send(product).expect(201);
    expect(res.body).toMatchObject({ code: CODE, retailPrice: '3500.00', version: 1, isActive: true, baseUom: 'PCS' });
    expect(res.body.uoms).toEqual([expect.objectContaining({ uomCode: 'PCS', factorToBase: '1', isBase: true })]);
    expect(res.body.barcodes).toEqual([expect.objectContaining({ code: BARCODE, uomCode: 'PCS' })]);
    createdId = res.body.id;

    const events = await prisma.outboxEvent.findMany({ where: { aggregateId: createdId } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'core.ProductCreated', status: 'PENDING' });
    const payload = events[0]!.payload as { companyId: string; actor: { roles: string[] }; summary: { code: string } };
    expect(payload.summary.code).toBe(CODE);
    expect(payload.actor.roles).toContain('ADMIN');

    const audit = await prisma.auditLog.findMany({ where: { entityId: createdId } });
    expect(audit.map((a) => a.action)).toEqual(['CREATE']);
  });

  it('outbox worker processes pending events', async () => {
    const outbox = app.get(OutboxService);
    expect(await outbox.processBatch()).toBeGreaterThanOrEqual(1);
    const ev = await prisma.outboxEvent.findFirstOrThrow({ where: { aggregateId: createdId } });
    expect(ev.status).toBe('PROCESSED');
    expect(ev.processedAt).not.toBeNull();
  });

  it('rejects mutations without the CSRF header', async () => {
    const { agent } = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const res = await agent.post('/api/v1/products').send({ ...product, code: `X-${RUN}` }).expect(403);
    expect(res.body.code).toBe('AUTH_CSRF_FORBIDDEN');
  });

  it('rejects duplicate code and duplicate barcode with 409', async () => {
    const { agent, csrf } = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const dupCode = await agent.post('/api/v1/products').set('x-csrf-token', csrf).send({ ...product, barcode: '' }).expect(409);
    expect(dupCode.body.code).toBe('CORE_DUPLICATE_PRODUCT_CODE');
    const dupBarcode = await agent.post('/api/v1/products').set('x-csrf-token', csrf).send({ ...product, code: `OTHER-${RUN}` }).expect(409);
    expect(dupBarcode.body.code).toBe('CORE_DUPLICATE_BARCODE');
  });

  it('returns field errors for invalid input', async () => {
    const { agent, csrf } = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const res = await agent
      .post('/api/v1/products')
      .set('x-csrf-token', csrf)
      .send({ ...product, code: `OK-${RUN}`, retailPrice: '1.234', baseUom: 'G4L' })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.errors.map((e: { path: string }) => e.path).sort()).toEqual(['baseUom', 'retailPrice']);
  });

  it('updates with optimistic locking and records a diff', async () => {
    const { agent, csrf } = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const ok = await agent.patch(`/api/v1/products/${createdId}`).set('x-csrf-token', csrf).send({ name: `Mi Goreng Baru ${RUN}`, version: 1 }).expect(200);
    expect(ok.body).toMatchObject({ name: `Mi Goreng Baru ${RUN}`, version: 2, retailPrice: '3500.00' });

    const stale = await agent.patch(`/api/v1/products/${createdId}`).set('x-csrf-token', csrf).send({ name: 'Basi', version: 1 }).expect(409);
    expect(stale.body.code).toBe('CORE_PRODUCT_VERSION_CONFLICT');

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityId: createdId, action: 'UPDATE' } });
    expect(audit.before).toEqual({ name: { from: `Mi Goreng Spesial ${RUN}`, to: `Mi Goreng Baru ${RUN}` } });
  });

  it('lists with search and paging', async () => {
    const { agent } = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const res = await agent.get('/api/v1/products').query({ q: RUN, pageSize: 10 }).expect(200);
    expect(res.body.meta).toMatchObject({ page: 1, pageSize: 10, total: 1 });
    expect(res.body.data[0].id).toBe(createdId);
  });

  it('returns 404 for an unknown id and 400 for a malformed id', async () => {
    const { agent } = await loginAs(app, 'admin', ADMIN_PASSWORD);
    await agent.get('/api/v1/products/0190a0a0-0000-7000-8000-000000000000').expect(404);
    await agent.get('/api/v1/products/not-a-uuid').expect(400);
  });

  it('a cashier can view but not create (403)', async () => {
    const { agent, csrf } = await loginAs(app, VIEWER.username, VIEWER.password);
    await agent.get('/api/v1/products').expect(200);
    const res = await agent.post('/api/v1/products').set('x-csrf-token', csrf).send({ ...product, code: `KASIR-${RUN}`, barcode: '' }).expect(403);
    expect(res.body.code).toBe('AUTH_PERMISSION_FORBIDDEN');
  });
});
