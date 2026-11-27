/** M10 B1 (ADR-037): company modules on/off — dependencies, effective permissions, audit. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { CompanyModulesDto, MeResponse } from '@vantor/contracts';
import { ADMIN_PASSWORD, VIEWER, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let companyId = '';

beforeAll(async () => {
  const t = await createTestApp();
  app = t.app;
  prisma = t.prisma;
  companyId = t.seeded.companyId;
  // A previous failed run must not leave modules off for the rest of the suite.
  await prisma.companyModule.deleteMany({ where: { companyId } });
});

afterAll(async () => {
  await prisma.companyModule.deleteMany({ where: { companyId } });
  await app?.close();
});

describe('Administrasi › Modul di server (B1)', () => {
  it('semua modul aktif kalau belum pernah diubah; hanya Admin yang boleh mengubah', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const r = (await a.agent.get('/api/v1/company-modules').expect(200)).body as CompanyModulesDto;
    expect(r.modules.every((m) => m.enabled)).toBe(true);
    expect(r.modules.map((m) => m.id)).toContain('hrd');
    const v = await loginAs(app, VIEWER.username, VIEWER.password);
    await v.agent.put('/api/v1/company-modules').set('x-csrf-token', v.csrf).send({ off: ['kantor'] }).expect(403);
  });

  it('ketergantungan dijaga: HRD tidak bisa dimatikan selama Absensi menyala', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const r = await a.agent.put('/api/v1/company-modules').set('x-csrf-token', a.csrf).send({ off: ['hrd'] }).expect(409);
    expect(JSON.stringify(r.body)).toContain('Matikan Absensi dulu');
    await a.agent.put('/api/v1/company-modules').set('x-csrf-token', a.csrf).send({ on: ['hrd'], off: ['hrd'] }).expect(400);
  });

  it('modul mati: izinnya hilang untuk semua orang di permintaan berikutnya, datanya tetap; menyala lagi = pulih', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const before = (await a.agent.get('/api/v1/auth/me').expect(200)).body as MeResponse;
    expect(before.permissions).toContain('office.scene.view');
    expect(before.modulesOff).toEqual([]);

    const r = (await a.agent.put('/api/v1/company-modules').set('x-csrf-token', a.csrf).send({ off: ['kantor', 'asisten'] }).expect(200)).body as CompanyModulesDto;
    expect(r.modules.filter((m) => !m.enabled).map((m) => m.id).sort()).toEqual(['asisten', 'kantor']);
    expect(r.history[0]).toMatchObject({ enabled: false, by: expect.any(String) });

    // Same session, next request: no re-login needed.
    const me = (await a.agent.get('/api/v1/auth/me').expect(200)).body as MeResponse;
    expect(me.permissions).not.toContain('office.scene.view');
    expect(me.permissions.some((p) => p.startsWith('assistant.'))).toBe(false);
    expect(me.permissions).toContain('core.system.view');
    expect(me.modulesOff?.sort()).toEqual(['asisten', 'kantor']);
    await a.agent.get('/api/v1/office/replay/days').expect(403);

    const back = (await a.agent.put('/api/v1/company-modules').set('x-csrf-token', a.csrf).send({ on: ['kantor', 'asisten'] }).expect(200)).body as CompanyModulesDto;
    expect(back.modules.every((m) => m.enabled)).toBe(true);
    const me2 = (await a.agent.get('/api/v1/auth/me').expect(200)).body as MeResponse;
    expect(me2.permissions).toContain('office.scene.view');
    await a.agent.get('/api/v1/office/replay/days').expect(200);

    const audit = await prisma.auditLog.findMany({ where: { companyId, entity: 'core.company_module', entityId: 'kantor' }, orderBy: { at: 'desc' }, take: 2 });
    expect(audit.map((x) => (x.after as { enabled: boolean }).enabled)).toEqual([true, false]);
  });

  it('HRD dan Absensi dimatikan bersama, lalu dinyalakan bersama', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    await a.agent.put('/api/v1/company-modules').set('x-csrf-token', a.csrf).send({ off: ['hrd', 'absensi', 'penggajian'] }).expect(200);
    const r = await a.agent.put('/api/v1/company-modules').set('x-csrf-token', a.csrf).send({ on: ['absensi'] }).expect(409);
    expect(JSON.stringify(r.body)).toContain('Absensi butuh HRD');
    const ok = (await a.agent.put('/api/v1/company-modules').set('x-csrf-token', a.csrf).send({ on: ['hrd', 'absensi', 'penggajian'] }).expect(200)).body as CompanyModulesDto;
    expect(ok.modules.every((m) => m.enabled)).toBe(true);
  });
});
