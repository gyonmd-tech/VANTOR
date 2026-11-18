/** M10 B3: HRD organisation, employees, custom fields, re-hire check, "Buatkan akun", Data Hub import. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { hash } from '@node-rs/argon2';
import { uuidv7 } from '@vantor/domain-kit';
import type { AccountCreatedDto, CustomFieldDto, DepartmentDto, HrEmployeeRowDto, HrOrgLookupsDto, NikMatchDto, PositionDto } from '@vantor/contracts';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import type { Actor } from '../src/platform/auth/actor.js';
import { HrEmployeesImporter } from '../src/modules/hr/employees.importer.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let companyId = '';
let branchId = '';
let branchCode = '';
const RUN = `B3${Date.now().toString(36).toUpperCase().slice(-5)}`;
const STAMP = String(Date.now()).slice(-10);
const nik = (n: number) => `3275${STAMP}${String(n).padStart(2, '0')}`;
const PW = 'Test-Hr-Password-1';
const lead = `lead.${RUN.toLowerCase()}`;
const staff = `hrs.${RUN.toLowerCase()}`;
const ids = { dep: '', pos: '', head: '', emp: '', field: '' };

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
  const b = await prisma.branch.findFirstOrThrow({ where: { companyId } });
  branchId = b.id;
  branchCode = b.code;
  await userWith(lead, 'ATASAN');
  await userWith(staff, 'STAF_HRD');
});
afterAll(async () => {
  await app?.close();
});

describe('HRD › Organisasi & Karyawan di server (B3)', () => {
  it('departemen, jabatan, dan lookups; departemen tak bisa jadi bawahan dirinya', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const dep = (await a.agent.post('/api/v1/hr/departments').set('x-csrf-token', a.csrf).send({ code: RUN, name: `Toko ${RUN}`, color: '#7DB213' }).expect(201)).body as DepartmentDto;
    ids.dep = dep.id;
    const child = (await a.agent.post('/api/v1/hr/departments').set('x-csrf-token', a.csrf).send({ code: `${RUN}-K`, name: 'Kasir', parentId: dep.id }).expect(201)).body as DepartmentDto;
    await a.agent.patch(`/api/v1/hr/departments/${dep.id}`).set('x-csrf-token', a.csrf).send({ parentId: child.id }).expect(409);
    await a.agent.post('/api/v1/hr/departments').set('x-csrf-token', a.csrf).send({ code: RUN, name: 'Dobel' }).expect(409);
    const pos = (await a.agent.post('/api/v1/hr/positions').set('x-csrf-token', a.csrf).send({ name: 'Kasir', level: 'Staf', departmentId: dep.id, seats: 3 }).expect(201)).body as PositionDto;
    ids.pos = pos.id;
    const L = (await a.agent.get('/api/v1/hr/lookups').expect(200)).body as HrOrgLookupsDto;
    expect(L.departments.map((d) => d.id)).toContain(dep.id);
    expect(L.positions.find((p) => p.id === pos.id)?.seats).toBe(3);
    expect(L.branches.length).toBeGreaterThan(0);
  });

  it('kolom tambahan: hanya pengatur HRD; pilihan butuh ≥2 isian', async () => {
    const s = await loginAs(app, staff, PW);
    await s.agent.post('/api/v1/hr/custom-fields').set('x-csrf-token', s.csrf).send({ label: `Ukuran seragam ${RUN}`, type: 'CHOICE', options: ['S', 'M', 'L'], required: true }).expect(403);
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    await a.agent.post('/api/v1/hr/custom-fields').set('x-csrf-token', a.csrf).send({ label: 'Satu pilihan', type: 'CHOICE', options: ['S'] }).expect(400);
    const f = (await a.agent.post('/api/v1/hr/custom-fields').set('x-csrf-token', a.csrf).send({ label: `Ukuran seragam ${RUN}`, type: 'CHOICE', options: ['S', 'M', 'L'], required: true, positionIds: [ids.pos] }).expect(201)).body as CustomFieldDto;
    ids.field = f.key;
    expect(f.key).toMatch(/^ukuran_seragam/);
  });

  it('karyawan baru: kolom wajib, NIK tersegel & tersamar, NIK aktif ganda ditolak', async () => {
    const s = await loginAs(app, staff, PW);
    const base = { gender: 'P', birthDate: '1998-04-12', phone: '081234567890', branchId, departmentId: ids.dep, positionId: ids.pos, supervisorId: null, joinDate: '2025-06-03', employmentType: 'PKWT', contractEnd: '2026-11-30', methods: ['HP'], address: 'Jl. Melati 7, Bekasi', bankName: 'BCA', bankAccount: '1234567890' };
    const missing = await s.agent.post('/api/v1/hr/employees').set('x-csrf-token', s.csrf).send({ ...base, name: 'Fitri Uji', nik: nik(1) });
    expect(missing.status).toBe(422);
    expect(JSON.stringify(missing.body)).toContain('wajib diisi');
    const head = (await s.agent.post('/api/v1/hr/employees').set('x-csrf-token', s.csrf).send({ ...base, name: 'Fitri Uji', nik: nik(1), employmentType: 'PKWTT', contractEnd: null, custom: { [ids.field]: 'M' } }).expect(201)).body as HrEmployeeRowDto;
    ids.head = head.id;
    expect(head.code).toMatch(/^EMP-\d{4}$/);
    expect(head.probationEnd).toBe('2025-09-03');
    const emp = (await s.agent.post('/api/v1/hr/employees').set('x-csrf-token', s.csrf).send({ ...base, name: 'Dewi Uji', nik: nik(2), supervisorId: head.id, custom: { [ids.field]: 'S' } }).expect(201)).body as HrEmployeeRowDto;
    ids.emp = emp.id;
    expect(emp.supervisorName).toBe('Fitri Uji');
    expect(emp.contract).toEqual({ no: 1, start: '2025-06-03', end: '2026-11-30' });
    expect(emp.sensitive.nik).toMatch(/^\d{4} •••• •••• \d{4}$/);
    expect(emp.sensitive.bankAccount).not.toContain('1234567890');
    expect(emp.branchCode).toBe(branchCode);
    const dup = await s.agent.post('/api/v1/hr/employees').set('x-csrf-token', s.csrf).send({ ...base, name: 'Dewi Kembar', nik: nik(2), custom: { [ids.field]: 'S' } });
    expect(dup.status).toBe(409);
    const row = await prisma.hrEmployeeSensitive.findUniqueOrThrow({ where: { employeeId: emp.id } });
    expect(JSON.stringify(row)).not.toContain(nik(2));
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entity: 'hr.employee', entityId: emp.id } });
    expect(JSON.stringify(audit)).not.toContain(nik(2));
  });

  it('karyawan keluar tercatat tanggalnya; NIK-nya dikenali saat rekrut ulang', async () => {
    const s = await loginAs(app, staff, PW);
    const off = (await s.agent.patch(`/api/v1/hr/employees/${ids.emp}`).set('x-csrf-token', s.csrf).send({ active: false }).expect(200)).body as HrEmployeeRowDto;
    expect(off.active).toBe(false);
    const m = (await s.agent.get(`/api/v1/hr/employees/by-nik?nik=${nik(2)}`).expect(200)).body as NikMatchDto;
    expect(m).toMatchObject({ id: ids.emp, name: 'Dewi Uji', active: false, positionName: 'Kasir' });
    expect(m.leftOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await s.agent.patch(`/api/v1/hr/employees/${ids.emp}`).set('x-csrf-token', s.csrf).send({ active: true }).expect(200);
    const list = (await s.agent.get('/api/v1/hr/employees').expect(200)).body as HrEmployeeRowDto[];
    expect(list.find((e) => e.id === ids.emp)?.active).toBe(true);
  });

  it('"Buatkan akun": kata sandi sementara sekali tampil, bisa dipakai login; atasan tim jadi Atasan', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const acc = (await a.agent.post(`/api/v1/hr/employees/${ids.head}/account`).set('x-csrf-token', a.csrf).send({ username: `fitri.${RUN.toLowerCase()}` }).expect(201)).body as AccountCreatedDto;
    expect(acc.temporaryPassword).toMatch(/^Vt[0-9a-f]{12}7$/);
    await a.agent.post(`/api/v1/hr/employees/${ids.head}/account`).set('x-csrf-token', a.csrf).send({ username: `fitri2.${RUN.toLowerCase()}` }).expect(409);
    const roles = await prisma.userRole.findMany({ where: { userId: acc.userId }, include: { role: true } });
    expect(roles.map((r) => r.role.code).sort()).toEqual(['ATASAN', 'KARYAWAN']);
    const f = await loginAs(app, acc.username, acc.temporaryPassword!);
    const me = (await f.agent.get('/api/v1/auth/me').expect(200)).body as { permissions: string[] };
    expect(me.permissions).toContain('attendance.team.view');
    expect(me.permissions).not.toContain('hr.employee.view');
    await f.agent.get('/api/v1/hr/employees').expect(403);
  });

  it('Atasan tidak bisa membuka daftar karyawan HRD maupun mengubahnya', async () => {
    const l = await loginAs(app, lead, PW);
    await l.agent.get('/api/v1/hr/employees').expect(403);
    await l.agent.patch(`/api/v1/hr/employees/${ids.emp}`).set('x-csrf-token', l.csrf).send({ name: 'Iseng' }).expect(403);
  });

  it('impor Data Hub: rencana, atasan ditaut setelah semua dibuat, data sensitif tersegel', async () => {
    const importer = app.get(HrEmployeesImporter);
    const admin = await prisma.user.findUniqueOrThrow({ where: { username: 'admin' } });
    const actor: Actor = { userId: admin.id, companyId, username: 'admin', fullName: 'Admin', roles: ['ADMIN'], roleIds: [], permissions: new Set(['hr.employee.manage']), branchIds: [], sessionId: 'x', requestId: 'r', ip: null };
    const row = (n: number, code: string, lead: string) => ({ rowNo: n, values: { kode: code, nama: `Impor ${code}`, jenis_kelamin: 'L', tanggal_lahir: '1990-01-02', hp: '081200000000', nik: nik(10 + n), cabang: branchCode, departemen: RUN, jabatan: 'Kasir', atasan: lead, status: 'PKWTT', tanggal_masuk: '2024-01-02', alamat: 'Jl. Impor 1, Bekasi', bank: 'BRI', rekening: '9876543210' } });
    const rows = [row(2, `${RUN}-A`, `${RUN}-B`), row(3, `${RUN}-B`, ''), row(4, `${RUN}-C`, 'TIDAK-ADA')];
    const plan = await prisma.tx((tx) => importer.plan(tx, actor, rows));
    expect(plan.map((p) => p.action)).toEqual(['CREATE', 'CREATE', 'ERROR']);
    const ok = rows.slice(0, 2);
    await prisma.tx(async (tx) => importer.apply(tx, actor, ok, await importer.plan(tx, actor, ok)));
    const a = await prisma.hrEmployee.findFirstOrThrow({ where: { companyId, code: `${RUN}-A` } });
    const b = await prisma.hrEmployee.findFirstOrThrow({ where: { companyId, code: `${RUN}-B` } });
    expect(a.supervisorId).toBe(b.id);
    const sens = await prisma.hrEmployeeSensitive.findUniqueOrThrow({ where: { employeeId: a.id } });
    expect(JSON.stringify(sens)).not.toContain('9876543210');
    const again = await prisma.tx((tx) => importer.plan(tx, actor, ok));
    expect(again.map((p) => p.action)).toEqual(['UNCHANGED', 'UNCHANGED']);
    const exported = await importer.exportRows(actor);
    const e = exported.find((x) => x.kode === `${RUN}-A`)!;
    expect(e.nik).toBe('');
    expect(e.rekening).toBe('');
    expect(e.atasan).toBe(`${RUN}-B`);
    await expect(prisma.tx((tx) => importer.plan(tx, { ...actor, permissions: new Set() }, ok))).rejects.toThrow(/izin/);
  });
});
