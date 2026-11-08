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
});
afterAll(async () => {
  await app?.close();
});

const product = {
  code: 'mie-goreng-85',
  name: 'Mi Goreng Spesial 85g',
  category: 'Mi Instan',
  baseUom: 'PCS',
  barcode: '8991000000017',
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
    expect(me.body.branchIds).toHaveLength(5);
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
    expect(res.body).toMatchObject({ code: 'MIE-GORENG-85', retailPrice: '3500.00', version: 1, isActive: true });
    createdId = res.body.id;

    const events = await prisma.outboxEvent.findMany({ where: { aggregateId: createdId } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'core.ProductCreated', status: 'PENDING' });
    const payload = events[0]!.payload as { companyId: string; actor: { roles: string[] }; summary: { code: string } };
    expect(payload.summary.code).toBe('MIE-GORENG-85');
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
    const res = await agent.post('/api/v1/products').send({ ...product, code: 'X-1' }).expect(403);
    expect(res.body.code).toBe('AUTH_CSRF_FORBIDDEN');
  });

  it('rejects duplicate code and duplicate barcode with 409', async () => {
    const { agent, csrf } = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const dupCode = await agent.post('/api/v1/products').set('x-csrf-token', csrf).send({ ...product, barcode: '' }).expect(409);
    expect(dupCode.body.code).toBe('CORE_DUPLICATE_PRODUCT_CODE');
    const dupBarcode = await agent.post('/api/v1/products').set('x-csrf-token', csrf).send({ ...product, code: 'OTHER-1' }).expect(409);
    expect(dupBarcode.body.code).toBe('CORE_DUPLICATE_BARCODE');
  });

  it('returns field errors for invalid input', async () => {
    const { agent, csrf } = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const res = await agent
      .post('/api/v1/products')
      .set('x-csrf-token', csrf)
      .send({ ...product, code: 'OK-2', retailPrice: '1.234', baseUom: 'GALON' })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.errors.map((e: { path: string }) => e.path).sort()).toEqual(['baseUom', 'retailPrice']);
  });

  it('updates with optimistic locking and records a diff', async () => {
    const { agent, csrf } = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const ok = await agent.patch(`/api/v1/products/${createdId}`).set('x-csrf-token', csrf).send({ retailPrice: '3750', version: 1 }).expect(200);
    expect(ok.body).toMatchObject({ retailPrice: '3750.00', version: 2 });

    const stale = await agent.patch(`/api/v1/products/${createdId}`).set('x-csrf-token', csrf).send({ name: 'Basi', version: 1 }).expect(409);
    expect(stale.body.code).toBe('CORE_PRODUCT_VERSION_CONFLICT');

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityId: createdId, action: 'UPDATE' } });
    expect(audit.before).toEqual({ retailPrice: { from: '3500.00', to: '3750.00' } });
  });

  it('lists with search and paging', async () => {
    const { agent } = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const res = await agent.get('/api/v1/products').query({ q: 'goreng', pageSize: 10 }).expect(200);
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
    const res = await agent.post('/api/v1/products').set('x-csrf-token', csrf).send({ ...product, code: 'KASIR-1', barcode: '' }).expect(403);
    expect(res.body.code).toBe('AUTH_PERMISSION_FORBIDDEN');
  });
});
