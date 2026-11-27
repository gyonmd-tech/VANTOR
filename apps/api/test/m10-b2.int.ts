/** M10 B2 (ADR-040): schema hr, built-in HR roles, sealed sensitive data, reveal & access log. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { hash } from '@node-rs/argon2';
import { uuidv7 } from '@vantor/domain-kit';
import type { AccessLogDto } from '@vantor/contracts';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import { HrSensitiveService } from '../src/modules/hr/hr.module.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let companyId = '';
const RUN = `B2${Date.now().toString(36).toUpperCase().slice(-5)}`;
const NIK = `3275${Date.now().toString().slice(-12)}`;
const ids = { emp: '', other: '' };
const PW = 'Test-Hr-Password-1';
const users = { manager: `hrm.${RUN.toLowerCase()}`, staff: `hrs.${RUN.toLowerCase()}`, lead: `lead.${RUN.toLowerCase()}` };

async function userWith(username: string, roleCode: string) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  await prisma.user.create({ data: { id: uuidv7(), companyId, username, fullName: `Uji ${roleCode}`, passwordHash: await hash(PW), roles: { create: [{ roleId: role.id }] } } });
}

beforeAll(async () => {
  const t = await createTestApp();
  app = t.app;
  prisma = t.prisma;
  companyId = t.seeded.companyId;
  await prisma.companyModule.deleteMany({ where: { companyId } });
  const branch = await prisma.branch.findFirstOrThrow({ where: { companyId } });
  const dep = await prisma.hrDepartment.create({ data: { id: uuidv7(), companyId, code: RUN, name: `Toko ${RUN}` } });
  const pos = await prisma.hrPosition.create({ data: { id: uuidv7(), companyId, departmentId: dep.id, name: 'Kasir', level: 'Staf' } });
  const mk = (code: string) => prisma.hrEmployee.create({ data: { id: uuidv7(), companyId, code, name: `Dewi ${code}`, gender: 'P', birthDate: new Date('1998-04-12'), phone: '081234567890', branchId: branch.id, departmentId: dep.id, positionId: pos.id, employmentType: 'PKWT', joinDate: new Date('2025-06-03') } });
  ids.emp = (await mk(`${RUN}-1`)).id;
  ids.other = (await mk(`${RUN}-2`)).id;
  const svc = app.get(HrSensitiveService);
  await prisma.tx((tx) => svc.write(tx, companyId, ids.emp, { nik: NIK, npwp: '12.345.678.9-012.000', bankName: 'BCA', bankAccount: '1234567890', address: 'Jl. Melati 7, RT 02/RW 05, Bekasi', ptkp: 'TK/0' }));
  await userWith(users.manager, 'MANAJER_HRD');
  await userWith(users.staff, 'STAF_HRD');
  await userWith(users.lead, 'ATASAN');
});

afterAll(async () => {
  await prisma.companyModule.deleteMany({ where: { companyId } });
  await app?.close();
});

describe('HRD di server (B2)', () => {
  it('peran HR bawaan dibuat dengan izinnya', async () => {
    const roles = await prisma.role.findMany({ where: { code: { in: ['MANAJER_HRD', 'STAF_HRD', 'ATASAN', 'KARYAWAN'] } }, include: { permissions: true } });
    expect(roles).toHaveLength(4);
    const perms = (code: string) => roles.find((r) => r.code === code)!.permissions.map((p) => p.permissionKey);
    expect(perms('MANAJER_HRD')).toContain('hr.access_log.view');
    expect(perms('STAF_HRD')).not.toContain('hr.access_log.view');
    expect(perms('ATASAN')).toEqual(expect.arrayContaining(['attendance.team.view']));
    expect(perms('KARYAWAN')).not.toContain('hr.employee.view');
  });

  it('data sensitif tersimpan tersegel; NIK dicari lewat hash', async () => {
    const row = await prisma.hrEmployeeSensitive.findUniqueOrThrow({ where: { employeeId: ids.emp } });
    expect(JSON.stringify(row)).not.toContain(NIK);
    expect(JSON.stringify(row)).not.toContain('1234567890');
    const svc = app.get(HrSensitiveService);
    expect(await svc.findByNik(companyId, NIK)).toEqual([ids.emp]);
    const m = await svc.masked(companyId, ids.emp);
    expect(m?.nik).toMatch(/^\d{4} •••• •••• \d{4}$/);
    expect(m?.bankAccount).toContain('7890');
    expect(m?.bankAccount).not.toContain('1234567890');
  });

  it('Admin harus menulis alasan; Manajer HRD tidak, tapi tetap tercatat', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const r = await a.agent.post(`/api/v1/hr/employees/${ids.emp}/reveal`).set('x-csrf-token', a.csrf).send({ field: 'NIK' });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(r.body)).toContain('Tulis alasan');
    const ok = (await a.agent.post(`/api/v1/hr/employees/${ids.emp}/reveal`).set('x-csrf-token', a.csrf).send({ field: 'NIK', reason: 'Lapor BPJS bulan ini' }).expect(201)).body;
    expect(ok).toEqual({ field: 'NIK', value: NIK });

    const m = await loginAs(app, users.manager, PW);
    const v = (await m.agent.post(`/api/v1/hr/employees/${ids.emp}/reveal`).set('x-csrf-token', m.csrf).send({ field: 'REKENING' }).expect(201)).body;
    expect(v.value).toBe('1234567890');
    const log = (await m.agent.get('/api/v1/hr/access-log').expect(200)).body as AccessLogDto[];
    const mine = log.filter((l) => l.subject.startsWith(`Dewi ${RUN}-1`));
    expect(mine.map((l) => l.actorRole).sort()).toEqual(['ADMIN', 'MANAJER_HRD']);
    expect(mine.find((l) => l.actorRole === 'ADMIN')?.reason).toBe('Lapor BPJS bulan ini');
  });

  it('Staf HRD tidak bisa membuka rekening; Atasan tidak bisa sama sekali; log hanya untuk yang berizin', async () => {
    const s = await loginAs(app, users.staff, PW);
    const r = await s.agent.post(`/api/v1/hr/employees/${ids.emp}/reveal`).set('x-csrf-token', s.csrf).send({ field: 'REKENING', reason: 'Cek gaji bulan ini' });
    expect(r.status).toBe(403);
    expect(JSON.stringify(r.body)).toContain('Staf HRD');
    await s.agent.post(`/api/v1/hr/employees/${ids.emp}/reveal`).set('x-csrf-token', s.csrf).send({ field: 'ALAMAT', reason: 'Kirim surat kontrak' }).expect(201);
    await s.agent.get('/api/v1/hr/access-log').expect(403);
    const l = await loginAs(app, users.lead, PW);
    await l.agent.post(`/api/v1/hr/employees/${ids.emp}/reveal`).set('x-csrf-token', l.csrf).send({ field: 'NIK', reason: 'Ingin tahu saja' }).expect(403);
    const other = await s.agent.post(`/api/v1/hr/employees/${ids.other}/reveal`).set('x-csrf-token', s.csrf).send({ field: 'NIK', reason: 'Belum ada datanya' });
    expect(other.status).toBe(404);
  });

  it('modul HRD mati → semua jalur HR tertutup, datanya tetap', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    await a.agent.put('/api/v1/company-modules').set('x-csrf-token', a.csrf).send({ off: ['hrd', 'absensi', 'penggajian'] }).expect(200);
    await a.agent.post(`/api/v1/hr/employees/${ids.emp}/reveal`).set('x-csrf-token', a.csrf).send({ field: 'NIK', reason: 'Lapor BPJS bulan ini' }).expect(403);
    await a.agent.get('/api/v1/hr/access-log').expect(403);
    await a.agent.put('/api/v1/company-modules').set('x-csrf-token', a.csrf).send({ on: ['hrd', 'absensi', 'penggajian'] }).expect(200);
    expect((await a.agent.get('/api/v1/hr/access-log').expect(200)).body.length).toBeGreaterThan(0);
  });
});
