import path from 'node:path';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { hash } from '@node-rs/argon2';
import { uuidv7 } from '@vantor/domain-kit';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/main.js';
import { PrismaService } from '../src/platform/prisma/prisma.service.js';
import { seed } from '../prisma/seed.js';

try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../../../.env'));
} catch {
  /* CI env */
}
process.env.DATABASE_URL = process.env.DATABASE_URL_TEST;
process.env.OUTBOX_WORKER = 'off'; // tests drive the worker explicitly
process.env.LOG_LEVEL = 'error';
process.env.NODE_ENV = 'test';
process.env.SIMULATION_ENABLED = 'true'; // ADR-030: only accounts with core.sim.clock are affected
process.env.AI_SETTINGS_KEY ??= 'test-only-ai-settings-key-0123456789'; // ADR-035

export const ADMIN_PASSWORD = 'Test-Admin-Password-1';
export const VIEWER = { username: 'kasir.test', password: 'Test-Kasir-Password-1' };

export async function createTestApp(customize?: (b: TestingModuleBuilder) => TestingModuleBuilder) {
  const builder = Test.createTestingModule({ imports: [AppModule] });
  const moduleRef = await (customize ? customize(builder) : builder).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: process.env.TEST_LOG ? ['error'] : false });
  configureApp(app);
  await app.init();
  const prisma = app.get(PrismaService);

  const s = await seed(prisma, { adminPassword: ADMIN_PASSWORD });
  // A cashier who may only view products (negative authorization tests).
  await prisma.user.upsert({
    where: { username: VIEWER.username },
    create: {
      id: uuidv7(),
      companyId: s.companyId,
      username: VIEWER.username,
      fullName: 'Kasir Test',
      passwordHash: await hash(VIEWER.password),
      roles: { create: [{ roleId: s.roleIds.CASHIER! }] },
    },
    update: {},
  });
  return { app, prisma, seeded: s };
}

/** Log in and return an agent that carries cookies plus the CSRF header for mutations. */
export async function loginAs(app: NestExpressApplication, username: string, password: string) {
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post('/api/v1/auth/login').send({ username, password }).expect(200);
  const csrf = (res.body as { csrfToken: string }).csrfToken;
  return { agent, csrf };
}
