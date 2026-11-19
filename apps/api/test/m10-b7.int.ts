/** M10 B7: HR tools for Asisten AI (no employee data to the model), HR events for Kantor 3D, on-leave share. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { hash } from '@node-rs/argon2';
import { uuidv7 } from '@vantor/domain-kit';
import { P, type LeaveTypeDto, type OfficeReplayDto, type ShiftDto } from '@vantor/contracts';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import type { Actor } from '../src/platform/auth/actor.js';
import { AssistantToolRegistry } from '../src/platform/assistant/tool-registry.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let companyId = '';
let branchId = '';
const RUN = `B7${Date.now().toString(36).toUpperCase().slice(-5)}`;
const PW = 'Test-Hr-Password-1';
const user = (k: string) => `${k}.${RUN.toLowerCase()}`;
const emp = { lead: '', a: '' };
const users = { lead: '', a: '' };
type S = Awaited<ReturnType<typeof loginAs>>;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const plus = (s: string, n: number) => ymd(new Date(Date.parse(`${s}T00:00:00Z`) + n * 86_400_000));
const today = ymd(new Date(Date.now() + 7 * 3_600_000));
const post = (s: S, url: string, body: object = {}) => s.agent.post(url).set('x-csrf-token', s.csrf).send(body);
const actorOf = (userId: string, perms: string[]): Actor => ({ userId, companyId, username: 'x', fullName: 'X', roles: [], roleIds: [], permissions: new Set(perms), branchIds: [branchId], sessionId: 's', requestId: 'r', ip: null });

async function person(key: keyof typeof emp, roleCode: string, depId: string, posId: string) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const userId = uuidv7();
  await prisma.user.create({ data: { id: userId, companyId, username: user(key), fullName: `Uji ${key}`, passwordHash: await hash(PW), roles: { create: [{ roleId: role.id }] } } });
  const id = uuidv7();
  await prisma.hrEmployee.create({
    data: { id, companyId, code: `${RUN}-${key}`, name: `Rahasia ${key} ${RUN}`, gender: 'L', birthDate: new Date('1990-01-01'), phone: '0811', branchId, departmentId: depId, positionId: posId, employmentType: 'PKWT', joinDate: new Date('2024-01-01'), contractNo: 1, contractStart: new Date('2024-01-01'), contractEnd: new Date(plus(today, 10)), userId, supervisorId: key === 'lead' ? null : emp.lead, methods: ['HP'] },
  });
  emp[key] = id;
  users[key] = userId;
}

beforeAll(async () => {
  const t = await createTestApp();
  app = t.app;
  prisma = t.prisma;
  companyId = t.seeded.companyId;
  await prisma.companyModule.deleteMany({ where: { companyId } });
  branchId = (await prisma.branch.findFirstOrThrow({ where: { companyId } })).id;
  const depId = uuidv7();
  await prisma.hrDepartment.create({ data: { id: depId, companyId, code: RUN, name: `Toko ${RUN}` } });
  const posId = uuidv7();
  await prisma.hrPosition.create({ data: { id: posId, companyId, departmentId: depId, name: 'Kasir', level: 'Staf' } });
  await person('lead', 'ATASAN', depId, posId);
  await person('a', 'KARYAWAN', depId, posId);
  const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
  const sh = ((await post(a, '/api/v1/hr/shifts', { code: RUN.slice(-6), name: 'Siang uji', start: '00:00', end: '23:59' }).expect(201)).body as ShiftDto).id;
  for (let i = 0; i < 3; i += 1) await a.agent.put('/api/v1/hr/schedule').set('x-csrf-token', a.csrf).send({ employeeId: emp.a, date: plus(today, i), shiftId: sh }).expect(200);
  await post(a, '/api/v1/hr/schedule/publish').expect(200);
  await prisma.$executeRawUnsafe(`CREATE SCHEMA IF NOT EXISTS analytics`);
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS analytics.mart_office_timeline (id text, company_id uuid, event_date date, "at" timestamptz, kind text, branch_code text, doc_no text, n int, amount numeric(18,2))`);
});
afterAll(async () => {
  await app?.close();
});

describe('HRD × Asisten AI & Kantor 3D (B7)', () => {
  it('lima alat HR terdaftar dengan izin yang tepat; data ke model tanpa nama karyawan', async () => {
    const reg = app.get(AssistantToolRegistry);
    const byName = new Map(reg.all().map((t) => [t.name, t]));
    expect(Object.fromEntries(['kehadiran_hari_ini', 'cuti_tim', 'saldo_cuti_saya', 'jadwal_saya', 'karyawan_kontrak_habis'].map((n) => [n, byName.get(n)?.permission]))).toEqual({
      kehadiran_hari_ini: P.hr.attendance,
      cuti_tim: P.attendance.team,
      saldo_cuti_saya: P.attendance.self,
      jadwal_saya: P.attendance.self,
      karyawan_kontrak_habis: P.hr.view,
    });
    // An employee is not offered HR-wide tools.
    expect(reg.forActor(new Set([P.attendance.self])).map((t) => t.name).sort()).toEqual(expect.arrayContaining(['jadwal_saya', 'saldo_cuti_saya']));
    expect(reg.forActor(new Set([P.attendance.self])).map((t) => t.name)).not.toContain('kehadiran_hari_ini');

    const admin = await prisma.user.findUniqueOrThrow({ where: { username: 'admin' } });
    const hr = actorOf(admin.id, [P.hr.attendance, P.hr.view]);
    const names = (await prisma.hrEmployee.findMany({ where: { companyId }, select: { name: true } })).map((e) => e.name);
    const k = await byName.get('kehadiran_hari_ini')!.run(hr, {});
    const kc = await byName.get('karyawan_kontrak_habis')!.run(hr, { hari: 30 });
    expect((kc.data as { jumlah: number }).jumlah).toBeGreaterThanOrEqual(2);
    expect(kc.table?.rows.some((r) => r[0] === `Rahasia a ${RUN}`)).toBe(true); // names stay in the table…
    for (const out of [k, kc]) for (const n of names) expect(JSON.stringify(out.data)).not.toContain(n); // …never in the data

    const me = actorOf(users.a, [P.attendance.self]);
    const j = await byName.get('jadwal_saya')!.run(me, { hari: 3 });
    expect((j.data as { jadwal: { shift: string }[] }).jadwal.map((x) => x.shift)).toEqual(['Siang uji', 'Siang uji', 'Siang uji']);
    const s = await byName.get('saldo_cuti_saya')!.run(me, {});
    expect(s.data).toHaveProperty('saldo_hari');
    const lead = actorOf(users.lead, [P.attendance.team]);
    const c = await byName.get('cuti_tim')!.run(lead, {});
    expect((c.data as { anggota_tim: number }).anggota_tim).toBe(1);
    expect(JSON.stringify(c.data)).not.toContain(`Rahasia a ${RUN}`);
  });

  it('kejadian HR masuk outbox (tap, jadwal terbit, cuti disetujui, porsi cuti) — ringkasan angka saja', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const k = await loginAs(app, user('a'), PW);
    const since = new Date(Date.now() - 1000);
    await post(k, '/api/v1/absensi/tap', { kind: 'IN', position: null, faceScore: 0.95, online: true }).expect(200);
    const types = (await a.agent.get('/api/v1/hr/leave-types').expect(200)).body as LeaveTypeDto[];
    const sick = types.find((t) => t.code === 'SAKIT')?.id ?? ((await post(a, '/api/v1/hr/leave-types', { code: 'SAKIT', name: 'Sakit', quotaDays: null }).expect(201)).body as LeaveTypeDto).id;
    await post(a, '/api/v1/hr/leave/record', { employeeId: emp.a, leaveTypeId: sick, from: plus(today, 1), to: plus(today, 1) }).expect(201);
    await post(a, '/api/v1/hr/leave/record', { employeeId: emp.a, leaveTypeId: sick, from: today, to: today }).expect(201);
    const evs = await prisma.outboxEvent.findMany({ where: { companyId, type: { startsWith: 'hr.' }, occurredAt: { gte: since } }, orderBy: { occurredAt: 'asc' } });
    const kinds = evs.map((e) => e.type);
    expect(kinds).toEqual(expect.arrayContaining(['hr.AttendanceTapped', 'hr.LeaveApproved', 'hr.StaffOnLeaveChanged']));
    expect(kinds.filter((t) => t === 'hr.LeaveApproved')).toHaveLength(2);
    for (const e of evs) expect(JSON.stringify(e.payload)).not.toContain('Rahasia');
  });

  it('putar ulang Kantor 3D membawa porsi karyawan cuti hari ini; saat HRD mati tidak ada', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const r = (await a.agent.get('/api/v1/office/replay').query({ date: today }).expect(200)).body as OfficeReplayDto;
    const leave = r.events.find((e) => e.kind === 'STAFF_ON_LEAVE');
    expect(leave?.n).toBeGreaterThanOrEqual(1);
    await prisma.companyModule.create({ data: { companyId, module: 'hrd', enabled: false } });
    await prisma.companyModule.create({ data: { companyId, module: 'absensi', enabled: false } });
    try {
      const off = (await a.agent.get('/api/v1/office/replay').query({ date: today }).expect(200)).body as OfficeReplayDto;
      expect(off.events.some((e) => e.kind === 'STAFF_ON_LEAVE')).toBe(false);
    } finally {
      await prisma.companyModule.deleteMany({ where: { companyId, module: { in: ['hrd', 'absensi'] } } });
    }
  });
});
