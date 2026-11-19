/** M10 B4: shifts, holiday calendar, schedule draft → publish, and "tukar shift" (colleague → supervisor). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { hash } from '@node-rs/argon2';
import { uuidv7 } from '@vantor/domain-kit';
import type { HolidayDto, HrOrgLookupsDto, HrRequestDto, ScheduleDraftDto, ScheduleEntryDto, ShiftDto } from '@vantor/contracts';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let companyId = '';
const RUN = `B4${Date.now().toString(36).toUpperCase().slice(-5)}`;
const PW = 'Test-Hr-Password-1';
const user = (k: string) => `${k}.${RUN.toLowerCase()}`;
const emp = { lead: '', a: '', b: '' };
const shift = { p: '', s: '' };

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const plus = (s: string, n: number) => ymd(new Date(Date.parse(`${s}T00:00:00Z`) + n * 86_400_000));
const today = ymd(new Date(Date.now() + 7 * 3_600_000));
/** A Monday a few weeks ahead, so nothing seeded or past gets in the way. */
const MON = (() => {
  let d = plus(today, 70 + (Math.floor(Date.now() / 1000) % 20) * 7);
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = plus(d, 1);
  return d;
})();
// Years far away keep holiday dates from colliding between runs.
const HOLIDAY = `${2090 + (Date.now() % 9)}-${String(1 + (Date.now() % 12)).padStart(2, '0')}-${String(1 + (Date.now() % 27)).padStart(2, '0')}`;

async function person(key: keyof typeof emp, roleCode: string, branchId: string, depId: string, posId: string) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const userId = uuidv7();
  await prisma.user.create({ data: { id: userId, companyId, username: user(key), fullName: `Uji ${key}`, passwordHash: await hash(PW), roles: { create: [{ roleId: role.id }] } } });
  const id = uuidv7();
  await prisma.hrEmployee.create({
    data: { id, companyId, code: `${RUN}-${key}`, name: `Uji ${key} ${RUN}`, gender: 'P', birthDate: new Date('1995-01-01'), phone: '0811', branchId, departmentId: depId, positionId: posId, employmentType: 'PKWTT', joinDate: new Date('2024-01-01'), userId, supervisorId: key === 'lead' ? null : emp.lead || null },
  });
  emp[key] = id;
}

beforeAll(async () => {
  const t = await createTestApp();
  app = t.app;
  prisma = t.prisma;
  companyId = t.seeded.companyId;
  await prisma.companyModule.deleteMany({ where: { companyId } });
  const branch = await prisma.branch.findFirstOrThrow({ where: { companyId } });
  const depId = uuidv7();
  await prisma.hrDepartment.create({ data: { id: depId, companyId, code: RUN, name: `Toko ${RUN}` } });
  const posId = uuidv7();
  await prisma.hrPosition.create({ data: { id: posId, companyId, departmentId: depId, name: 'Kasir', level: 'Staf' } });
  await person('lead', 'ATASAN', branch.id, depId, posId);
  await person('a', 'KARYAWAN', branch.id, depId, posId);
  await person('b', 'KARYAWAN', branch.id, depId, posId);
});
afterAll(async () => {
  await app?.close();
});

const csrfPost = (s: Awaited<ReturnType<typeof loginAs>>, url: string, body: object = {}) => s.agent.post(url).set('x-csrf-token', s.csrf).send(body);
const csrfPut = (s: Awaited<ReturnType<typeof loginAs>>, url: string, body: object) => s.agent.put(url).set('x-csrf-token', s.csrf).send(body);

describe('HRD › Jadwal & tukar shift di server (B4)', () => {
  it('shift dan kalender libur: kode unik, jam dicek, muncul di lookups', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const code = RUN.slice(-6);
    shift.p = ((await csrfPost(a, '/api/v1/hr/shifts', { code: `${code}P`, name: 'Pagi uji', start: '07:00', end: '15:00', breakStart: '11:30' }).expect(201)).body as ShiftDto).id;
    shift.s = ((await csrfPost(a, '/api/v1/hr/shifts', { code: `${code}S`, name: 'Siang uji', start: '14:00', end: '22:00' }).expect(201)).body as ShiftDto).id;
    await csrfPost(a, '/api/v1/hr/shifts', { code: `${code}P`, name: 'Dobel', start: '07:00', end: '15:00' }).expect(409);
    await csrfPost(a, '/api/v1/hr/shifts', { code: `${code}X`, name: 'Salah', start: '25:00', end: '15:00' }).expect(400);
    const upd = (await a.agent.patch(`/api/v1/hr/shifts/${shift.s}`).set('x-csrf-token', a.csrf).send({ end: '21:30' }).expect(200)).body as ShiftDto;
    expect(upd.end).toBe('21:30');

    const list = (await csrfPost(a, '/api/v1/hr/holidays', { date: HOLIDAY, name: 'Libur uji', kind: 'PERUSAHAAN' }).expect(201)).body as HolidayDto[];
    expect(list.some((h) => h.date === HOLIDAY)).toBe(true);
    await csrfPost(a, '/api/v1/hr/holidays', { date: HOLIDAY, name: 'Lagi', kind: 'PERUSAHAAN' }).expect(409);
    const after = (await a.agent.delete(`/api/v1/hr/holidays/${HOLIDAY}`).set('x-csrf-token', a.csrf).expect(200)).body as HolidayDto[];
    expect(after.some((h) => h.date === HOLIDAY)).toBe(false);

    const L = (await a.agent.get('/api/v1/hr/lookups').expect(200)).body as HrOrgLookupsDto;
    expect(L.shifts.map((s) => s.id)).toEqual(expect.arrayContaining([shift.p, shift.s]));
    // An employee cannot change shifts.
    const k = await loginAs(app, user('a'), PW);
    await csrfPost(k, '/api/v1/hr/shifts', { code: `${code}Z`, name: 'Tidak boleh', start: '07:00', end: '15:00' }).expect(403);
  });

  it('jadwal: perubahan HR jadi draf, karyawan baru melihatnya setelah Terbitkan; salin minggu', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const k = await loginAs(app, user('a'), PW);
    const mine = async () => (await k.agent.get('/api/v1/absensi/schedule').query({ from: MON, to: plus(MON, 13) }).expect(200)).body as ScheduleEntryDto[];

    let d = (await csrfPut(a, '/api/v1/hr/schedule', { employeeId: emp.a, date: MON, shiftId: shift.p }).expect(200)).body as ScheduleDraftDto;
    expect(d.changes).toContainEqual({ employeeId: emp.a, date: MON, from: null, to: shift.p });
    // Not published yet: the employee still sees the day as off.
    expect((await mine()).every((x) => x.shiftId === null)).toBe(true);
    // Setting it back to what employees see removes the change.
    d = (await csrfPut(a, '/api/v1/hr/schedule', { employeeId: emp.a, date: MON, shiftId: null }).expect(200)).body as ScheduleDraftDto;
    expect(d.changes.some((c) => c.employeeId === emp.a)).toBe(false);

    await csrfPut(a, '/api/v1/hr/schedule', { employeeId: emp.a, date: MON, shiftId: shift.p }).expect(200);
    await csrfPut(a, '/api/v1/hr/schedule', { employeeId: emp.b, date: MON, shiftId: shift.s }).expect(200);
    await csrfPut(a, '/api/v1/hr/schedule', { employeeId: emp.a, date: plus(MON, 1), shiftId: shift.s }).expect(200);
    const hrView = (await a.agent.get('/api/v1/hr/schedule').query({ from: MON, to: plus(MON, 6), employeeIds: `${emp.a},${emp.b}` }).expect(200)).body as ScheduleEntryDto[];
    expect(hrView).toContainEqual({ employeeId: emp.b, date: MON, shiftId: shift.s });

    // Copy week 1 → week 2 for A (draft included).
    d = (await csrfPost(a, '/api/v1/hr/schedule/copy-week', { fromMonday: MON, toMonday: plus(MON, 7), employeeIds: [emp.a] }).expect(200)).body as ScheduleDraftDto;
    expect(d.changes).toContainEqual({ employeeId: emp.a, date: plus(MON, 7), from: null, to: shift.p });
    expect(d.changes).toContainEqual({ employeeId: emp.a, date: plus(MON, 8), from: null, to: shift.s });
    await csrfPost(a, '/api/v1/hr/schedule/copy-week', { fromMonday: plus(MON, 1), toMonday: plus(MON, 7), employeeIds: [emp.a] }).expect(400);

    d = (await csrfPost(a, '/api/v1/hr/schedule/publish').expect(200)).body as ScheduleDraftDto;
    expect(d.changes).toEqual([]);
    expect(d.publishedAt).not.toBeNull();
    expect(await mine()).toEqual(expect.arrayContaining([{ employeeId: emp.a, date: MON, shiftId: shift.p }, { employeeId: emp.a, date: plus(MON, 8), shiftId: shift.s }]));
    await csrfPost(a, '/api/v1/hr/schedule/publish').expect(422);
    await k.agent.get('/api/v1/hr/schedule').query({ from: MON, to: MON }).expect(403);
  });

  it('tukar shift: rekan dulu, lalu atasan; jadwal berganti setelah disetujui', async () => {
    const ka = await loginAs(app, user('a'), PW);
    const kb = await loginAs(app, user('b'), PW);
    const lead = await loginAs(app, user('lead'), PW);
    const q = (await csrfPost(ka, '/api/v1/absensi/requests/swap', { date: MON, withEmployeeId: emp.b, reason: 'Ada acara keluarga' }).expect(201)).body as HrRequestDto;
    expect(q.swap).toEqual({ date: MON, withEmployeeId: emp.b, myShiftId: shift.p, theirShiftId: shift.s });
    expect(q.steps.map((s) => [s.role, s.approverId])).toEqual([
      ['REKAN', emp.b],
      ['ATASAN', emp.lead],
    ]);
    await csrfPost(ka, '/api/v1/absensi/requests/swap', { date: MON, withEmployeeId: emp.b }).expect(409);
    await csrfPost(ka, '/api/v1/absensi/requests/swap', { date: MON, withEmployeeId: emp.a }).expect(422);

    await csrfPost(ka, `/api/v1/absensi/requests/${q.id}/decide`, { decision: 'SETUJU' }).expect(403);
    await csrfPost(lead, `/api/v1/absensi/requests/${q.id}/decide`, { decision: 'SETUJU' }).expect(403);
    expect(((await kb.agent.get('/api/v1/absensi/approvals').expect(200)).body as HrRequestDto[]).map((r) => r.id)).toContain(q.id);
    const afterB = (await csrfPost(kb, `/api/v1/absensi/requests/${q.id}/decide`, { decision: 'SETUJU' }).expect(200)).body as HrRequestDto;
    expect(afterB.status).toBe('MENUNGGU');
    expect(((await lead.agent.get('/api/v1/absensi/approvals').expect(200)).body as HrRequestDto[]).map((r) => r.id)).toContain(q.id);
    const done = (await csrfPost(lead, `/api/v1/absensi/requests/${q.id}/decide`, { decision: 'SETUJU', note: 'Oke' }).expect(200)).body as HrRequestDto;
    expect(done.status).toBe('DISETUJUI');
    await csrfPost(lead, `/api/v1/absensi/requests/${q.id}/decide`, { decision: 'SETUJU' }).expect(409);

    const sa = (await ka.agent.get('/api/v1/absensi/schedule').query({ from: MON, to: MON }).expect(200)).body as ScheduleEntryDto[];
    const sb = (await kb.agent.get('/api/v1/absensi/schedule').query({ from: MON, to: MON }).expect(200)).body as ScheduleEntryDto[];
    expect(sa[0]?.shiftId).toBe(shift.s);
    expect(sb[0]?.shiftId).toBe(shift.p);
    const mine = (await ka.agent.get('/api/v1/absensi/requests').expect(200)).body as HrRequestDto[];
    expect(mine.find((r) => r.id === q.id)?.status).toBe('DISETUJUI');
  });

  it('menolak butuh alasan; pengaju bisa membatalkan; jadwal yang berubah menggagalkan persetujuan', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const ka = await loginAs(app, user('a'), PW);
    const kb = await loginAs(app, user('b'), PW);
    const lead = await loginAs(app, user('lead'), PW);
    const D = plus(MON, 1); // A: Siang, B: off
    const q1 = (await csrfPost(ka, '/api/v1/absensi/requests/swap', { date: D, withEmployeeId: emp.b }).expect(201)).body as HrRequestDto;
    await csrfPost(kb, `/api/v1/absensi/requests/${q1.id}/decide`, { decision: 'TOLAK' }).expect(400);
    const rejected = (await csrfPost(kb, `/api/v1/absensi/requests/${q1.id}/decide`, { decision: 'TOLAK', note: 'Saya ada kuliah' }).expect(200)).body as HrRequestDto;
    expect(rejected.status).toBe('DITOLAK');

    const q2 = (await csrfPost(ka, '/api/v1/absensi/requests/swap', { date: D, withEmployeeId: emp.b }).expect(201)).body as HrRequestDto;
    expect(((await csrfPost(ka, `/api/v1/absensi/requests/${q2.id}/cancel`).expect(200)).body as HrRequestDto).status).toBe('DIBATALKAN');

    const q3 = (await csrfPost(ka, '/api/v1/absensi/requests/swap', { date: D, withEmployeeId: emp.b }).expect(201)).body as HrRequestDto;
    await csrfPost(kb, `/api/v1/absensi/requests/${q3.id}/decide`, { decision: 'SETUJU' }).expect(200);
    await csrfPut(a, '/api/v1/hr/schedule', { employeeId: emp.b, date: D, shiftId: shift.s }).expect(200);
    await csrfPost(a, '/api/v1/hr/schedule/publish').expect(200);
    await csrfPost(lead, `/api/v1/absensi/requests/${q3.id}/decide`, { decision: 'SETUJU' }).expect(409);
    const hrList = (await a.agent.get('/api/v1/hr/requests').query({ kind: 'TUKAR', status: 'MENUNGGU' }).expect(200)).body as HrRequestDto[];
    expect(hrList.map((r) => r.id)).toContain(q3.id);
  });

  it('akun tanpa data karyawan tidak punya ruang Absensi', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const r = await a.agent.get('/api/v1/absensi/requests');
    expect(r.status).toBe(403);
  });
});
