/** M10 B5: HR settings, phone taps, daily status, corrections, attendance machines, recap & periods. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { hash } from '@node-rs/argon2';
import { uuidv7 } from '@vantor/domain-kit';
import type { AttendanceDayDto, AttendanceEventDto, DeviceDto, HrRequestDto, HrSettingsDto, MachineIngestDto, MachinePinDto, MonthRowDto, PeriodStateDto, ShiftDto, TapResultDto } from '@vantor/contracts';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import { HrAttendanceService } from '../src/modules/hr/attendance.service.js';
import { parseMachineFile } from '../src/modules/hr/machines.service.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let companyId = '';
let branchId = '';
const RUN = `B5${Date.now().toString(36).toUpperCase().slice(-5)}`;
const PW = 'Test-Hr-Password-1';
const user = (k: string) => `${k}.${RUN.toLowerCase()}`;
const emp = { lead: '', a: '', b: '' };
const shift = { p: '', n: '' };
type S = Awaited<ReturnType<typeof loginAs>>;

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const plus = (s: string, n: number) => ymd(new Date(Date.parse(`${s}T00:00:00Z`) + n * 86_400_000));
const today = ymd(new Date(Date.now() + 7 * 3_600_000));
const D = plus(today, -3);
const D2 = plus(today, -2);
// A long-gone month nobody else touches, so closing it never collides between runs.
const OLD = `${1950 + (Date.now() % 70)}-${String(1 + (Math.floor(Date.now() / 1000) % 12)).padStart(2, '0')}`;
const HERE = { lat: -6.2383, lng: 106.9756 };

async function person(key: keyof typeof emp, roleCode: string, depId: string, posId: string) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const userId = uuidv7();
  await prisma.user.create({ data: { id: userId, companyId, username: user(key), fullName: `Uji ${key}`, passwordHash: await hash(PW), roles: { create: [{ roleId: role.id }] } } });
  const id = uuidv7();
  await prisma.hrEmployee.create({
    data: { id, companyId, code: `${RUN}-${key}`, name: `Uji ${key} ${RUN}`, gender: 'L', birthDate: new Date('1990-01-01'), phone: '0811', branchId, departmentId: depId, positionId: posId, employmentType: 'PKWTT', joinDate: new Date('2024-01-01'), userId, supervisorId: key === 'lead' ? null : emp.lead, methods: ['HP'] },
  });
  emp[key] = id;
}
const post = (s: S, url: string, body: object = {}) => s.agent.post(url).set('x-csrf-token', s.csrf).send(body);
const put = (s: S, url: string, body: object) => s.agent.put(url).set('x-csrf-token', s.csrf).send(body);
const patch = (s: S, url: string, body: object) => s.agent.patch(url).set('x-csrf-token', s.csrf).send(body);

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
  await person('b', 'KARYAWAN', depId, posId);

  const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
  const code = RUN.slice(-6);
  shift.p = ((await post(a, '/api/v1/hr/shifts', { code: `${code}P`, name: 'Pagi', start: '07:00', end: '15:00', breakStart: '11:00' }).expect(201)).body as ShiftDto).id;
  shift.n = ((await post(a, '/api/v1/hr/shifts', { code: `${code}N`, name: 'Malam', start: '22:00', end: '06:00', breakStart: '02:00' }).expect(201)).body as ShiftDto).id;
  for (const [e, d, s] of [
    [emp.a, D, shift.p],
    [emp.a, D2, shift.p],
    [emp.b, D, shift.n],
    [emp.a, today, shift.p],
  ] as const)
    await put(a, '/api/v1/hr/schedule', { employeeId: e, date: d, shiftId: s }).expect(200);
  await post(a, '/api/v1/hr/schedule/publish').expect(200);
  await patch(a, `/api/v1/hr/branches/${branchId}`, { ...HERE, radiusM: 100, methods: ['HP', 'MESIN'] }).expect(200);
});
afterAll(async () => {
  await app?.close();
});

describe('HRD › Kehadiran di server (B5)', () => {
  it('pengaturan: bawaan, ubah dengan batas, hanya pengatur HRD', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const s0 = (await a.agent.get('/api/v1/hr/settings').expect(200)).body as HrSettingsDto;
    expect(s0.attendance.photoRetentionDays).toBeGreaterThan(0);
    await patch(a, '/api/v1/hr/settings', { attendance: { graceMinutes: 90 } }).expect(400);
    await patch(a, '/api/v1/hr/settings', { overtime: { maxPerDay: 6, maxPerWeek: 4 } }).expect(422);
    const s1 = (await patch(a, '/api/v1/hr/settings', { attendance: { graceMinutes: s0.attendance.graceMinutes } }).expect(200)).body as HrSettingsDto;
    expect(s1.attendance.graceMinutes).toBe(s0.attendance.graceMinutes);
    const k = await loginAs(app, user('a'), PW);
    await patch(k, '/api/v1/hr/settings', { attendance: { graceMinutes: 0 } }).expect(403);
    await patch(a, `/api/v1/hr/branches/${branchId}`, { radiusM: 5 }).expect(400);
  });

  it('absen HP: di luar radius butuh alasan, wajah 3 kali, tap ganda sama, antrean basi ditolak, foto dihapus sesuai retensi', async () => {
    const k = await loginAs(app, user('a'), PW);
    const far = { lat: HERE.lat + 0.01, lng: HERE.lng };
    const out = (await post(k, '/api/v1/absensi/tap', { kind: 'IN', position: far, faceScore: 0.95, online: true }).expect(200)).body as TapResultDto;
    expect(out).toMatchObject({ ok: false, problem: 'OUTSIDE', radiusM: 100 });
    const face = (await post(k, '/api/v1/absensi/tap', { kind: 'IN', position: HERE, faceScore: 0.4, online: true, attempt: 1 }).expect(200)).body as TapResultDto;
    expect(face).toMatchObject({ ok: false, problem: 'FACE', attempt: 2, maxAttempts: 3 });
    const photo = `data:image/jpeg;base64,${Buffer.from('fake-jpeg').toString('base64')}`;
    const ok = (await post(k, '/api/v1/absensi/tap', { kind: 'IN', position: HERE, faceScore: 0.4, online: true, attempt: 3, photo }).expect(200)).body as TapResultDto & { ok: true };
    expect(ok.ok).toBe(true);
    expect(ok.event.source).toBe('HP');
    expect(ok.event.distanceM).toBeLessThan(5);
    const again = (await post(k, '/api/v1/absensi/tap', { kind: 'IN', position: HERE, faceScore: 0.95, online: true }).expect(200)).body as TapResultDto & { ok: true };
    expect(again.event.id).toBe(ok.event.id);
    await post(k, '/api/v1/absensi/tap', { kind: 'OUT', position: HERE, faceScore: 0.95, online: false, at: new Date(Date.now() - 30 * 3_600_000).toISOString() }).expect(422);
    const outside = (await post(k, '/api/v1/absensi/tap', { kind: 'OUT', position: far, faceScore: 0.95, online: true, outsideReason: 'Antar barang ke pelanggan' }).expect(200)).body as TapResultDto & { ok: true };
    expect(outside.event.outsideReason).toBe('Antar barang ke pelanggan');

    const t = (await k.agent.get('/api/v1/absensi/today').expect(200)).body as { day: AttendanceDayDto; events: AttendanceEventDto[] };
    expect(t.events.map((e) => e.id)).toContain(ok.event.id);
    expect(t.day.shiftId).toBe(shift.p);

    expect(await prisma.hrAttendancePhoto.count({ where: { eventId: ok.event.id } })).toBe(1);
    await app.get(HrAttendanceService).purgePhotos(new Date(Date.now() + 400 * 86_400_000));
    expect(await prisma.hrAttendancePhoto.count({ where: { eventId: ok.event.id } })).toBe(0);
    // No account link → no Absensi.
    const admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
    await post(admin, '/api/v1/absensi/tap', { kind: 'IN', position: HERE, faceScore: 1, online: true }).expect(403);
  });

  it('status harian: telat dari jadwal; shift malam pulang besok pagi tetap hari itu', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    await post(a, '/api/v1/hr/attendance/fix', { employeeId: emp.a, date: D, kind: 'IN', time: '07:20', reason: 'Mesin rusak' }).expect(201);
    await post(a, '/api/v1/hr/attendance/fix', { employeeId: emp.a, date: D, kind: 'OUT', time: '15:05', reason: 'Mesin rusak' }).expect(201);
    await post(a, '/api/v1/hr/attendance/fix', { employeeId: emp.b, date: D, kind: 'IN', time: '21:55', reason: 'Lupa' }).expect(201);
    await post(a, '/api/v1/hr/attendance/fix', { employeeId: emp.b, date: D, kind: 'OUT', time: '06:10', reason: 'Lupa' }).expect(201);
    await post(a, '/api/v1/hr/attendance/fix', { employeeId: emp.a, date: plus(today, 2), kind: 'IN', time: '07:00', reason: 'Belum terjadi' }).expect(422);

    const [da] = (await a.agent.get('/api/v1/hr/attendance/range').query({ employeeId: emp.a, from: D, to: D }).expect(200)).body as AttendanceDayDto[];
    expect(da).toMatchObject({ status: 'TERLAMBAT', lateMinutes: 20, earlyMinutes: 0 });
    const [db] = (await a.agent.get('/api/v1/hr/attendance/range').query({ employeeId: emp.b, from: D, to: D }).expect(200)).body as AttendanceDayDto[];
    expect(db!.status).toBe('HADIR');
    expect(db!.outAt).toBe(`${plus(D, 1)}T06:10:00+07:00`);
    const days = (await a.agent.get('/api/v1/hr/attendance/days').query({ date: D, employeeIds: `${emp.a},${emp.b}` }).expect(200)).body as AttendanceDayDto[];
    expect(days).toHaveLength(2);
    const evs = (await a.agent.get('/api/v1/hr/attendance/events').query({ date: D }).expect(200)).body as AttendanceEventDto[];
    expect(evs.filter((e) => e.employeeId === emp.a).every((e) => e.source === 'KOREKSI')).toBe(true);
    // Day without taps that is over: alpa.
    const [d2] = (await a.agent.get('/api/v1/hr/attendance/range').query({ employeeId: emp.a, from: D2, to: D2 }).expect(200)).body as AttendanceDayDto[];
    expect(d2!.status).toBe('ALPA');
  });

  it('koreksi absen dari karyawan: atasan menyetujui → tap koreksi masuk, status hari berubah', async () => {
    const k = await loginAs(app, user('a'), PW);
    const lead = await loginAs(app, user('lead'), PW);
    const q = (await post(k, '/api/v1/absensi/requests/correction', { date: D2, kind: 'IN', time: '06:58', why: 'HP mati' }).expect(201)).body as HrRequestDto;
    expect(q.steps.map((s) => [s.role, s.approverId])).toEqual([['ATASAN', emp.lead]]);
    await post(k, '/api/v1/absensi/requests/correction', { date: D2, kind: 'IN', time: '06:59', why: 'Lagi' }).expect(409);
    const waiting = (await lead.agent.get('/api/v1/absensi/approvals').expect(200)).body as HrRequestDto[];
    expect(waiting.find((r) => r.id === q.id)?.employeeName).toBe(`Uji a ${RUN}`);
    expect(((await post(lead, `/api/v1/absensi/requests/${q.id}/decide`, { decision: 'SETUJU' }).expect(200)).body as HrRequestDto).status).toBe('DISETUJUI');
    const [d2] = (await k.agent.get('/api/v1/absensi/days').query({ from: D2, to: D2 }).expect(200)).body as AttendanceDayDto[];
    expect(d2!.status).toBe('LUPA_PULANG');
    expect(d2!.inAt).toBe(`${D2}T06:58:00+07:00`);
    const team = (await lead.agent.get('/api/v1/absensi/team').expect(200)).body as { members: { id: string }[]; today: AttendanceDayDto[] };
    expect(team.members.map((m) => m.id)).toEqual(expect.arrayContaining([emp.a, emp.b]));
    await k.agent.get('/api/v1/absensi/team').expect(403);
  });

  it('mesin: token sekali tampil, kiriman ganda diabaikan, ID belum dipetakan menunggu, impor file', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const dev = (await post(a, '/api/v1/hr/devices', { code: `${RUN}-API`, model: 'Solution X100', branchId, method: 'API' }).expect(201)).body as DeviceDto & { token: string };
    expect(dev.token).toBeTruthy();
    expect(((await a.agent.get('/api/v1/hr/devices').expect(200)).body as DeviceDto[]).find((d) => d.id === dev.id)).not.toHaveProperty('token');
    const records = [
      { pin: '501', at: `${D2} 08:01:00`, kind: null, name: 'BUDI' },
      { pin: '501', at: `${D2} 17:02:00`, kind: null },
    ];
    await app.getHttpAdapter().getInstance();
    const supertest = (await import('supertest')).default;
    const http = app.getHttpServer();
    const r1 = (await supertest(http).post('/api/v1/hr/machine/push').set('x-device-token', dev.token).send({ records }).expect(200)).body as MachineIngestDto;
    expect(r1).toMatchObject({ received: 2, added: 2, duplicates: 0, unmapped: 2 });
    const r2 = (await supertest(http).post('/api/v1/hr/machine/push').set('x-device-token', dev.token).send({ records }).expect(200)).body as MachineIngestDto;
    expect(r2).toMatchObject({ added: 0, duplicates: 2 });
    await supertest(http).post('/api/v1/hr/machine/push').set('x-device-token', 'salah').send({ records }).expect(403);

    const pin = (await put(a, '/api/v1/hr/machine-pins', { deviceId: dev.id, pin: '501', employeeId: emp.b }).expect(200)).body as MachinePinDto;
    expect(pin).toMatchObject({ employeeId: emp.b, nameOnDevice: 'BUDI', records: 2 });
    const evs = await prisma.hrAttendanceEvent.findMany({ where: { employeeId: emp.b, source: 'MESIN', deviceId: dev.id }, orderBy: { at: 'asc' } });
    expect(evs.map((e) => e.kind)).toEqual(['IN', 'OUT']);

    // Rotating the token stops the old one.
    const rot = (await post(a, `/api/v1/hr/devices/${dev.id}/token`).expect(200)).body as { token: string };
    await supertest(http).post('/api/v1/hr/machine/push').set('x-device-token', dev.token).send({ records }).expect(403);
    // Module off → the machine is refused too.
    await prisma.companyModule.create({ data: { companyId, module: 'hrd', enabled: false } });
    try {
      await supertest(http).post('/api/v1/hr/machine/push').set('x-device-token', rot.token).send({ records }).expect(403);
    } finally {
      await prisma.companyModule.deleteMany({ where: { companyId, module: 'hrd' } });
    }

    const file = (await post(a, '/api/v1/hr/devices', { code: `${RUN}-F`, model: 'ZKTeco K40', branchId, method: 'FILE' }).expect(201)).body as DeviceDto & { token: null };
    expect(file.token).toBeNull();
    const content = `502\t${D2} 07:55:10\t1\t0\t0\n502\t${D2} 16:01:00\t1\t1\t0\nxx\tbukan tanggal\n`;
    const imp = (await post(a, '/api/v1/hr/machine-import', { deviceId: file.id, format: 'ZK_ATTLOG', content }).expect(200)).body as MachineIngestDto;
    expect(imp).toMatchObject({ received: 2, added: 2, unmapped: 2 });
    expect(imp.rejected).toHaveLength(1);
  });

  it('pembaca file mesin: CSV dengan judul, status masuk/pulang', () => {
    const r = parseMachineFile('CSV', 'pin,waktu,status,nama\n7,2026-11-03 07:58,0,ANI\n7,2026-11-03 17:01,1,ANI\n,2026-11-03 08:00,0,\n');
    expect(r.punches.map((p) => [p.pin, p.kind, p.name])).toEqual([
      ['7', 'IN', 'ANI'],
      ['7', 'OUT', 'ANI'],
    ]);
    expect(r.punches[0]!.at.toISOString()).toBe('2026-11-03T00:58:00.000Z');
    expect(r.rejected).toEqual([{ line: 4, reason: 'ID mesin kosong atau tidak valid' }]);
  });

  it('rekap bulanan & tutup periode: bulan berjalan tidak bisa ditutup; setelah ditutup absen bulan itu terkunci', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const rows = (await a.agent.get(`/api/v1/hr/attendance/recap/${D.slice(0, 7)}`).expect(200)).body as MonthRowDto[];
    const ra = rows.find((r) => r.employeeId === emp.a)!;
    expect(ra.totals.lateCount).toBeGreaterThanOrEqual(D.slice(0, 7) === D2.slice(0, 7) ? 1 : 0);
    expect(ra.days.length).toBeGreaterThanOrEqual(28);
    await post(a, `/api/v1/hr/periods/${today.slice(0, 7)}/close`).expect(422);

    const p0 = (await a.agent.get(`/api/v1/hr/periods/${OLD}`).expect(200)).body as PeriodStateDto;
    expect(p0.leads.map((l) => l.id)).toContain(emp.lead);
    const p1 = (await put(a, `/api/v1/hr/periods/${OLD}/leads`, { leadId: emp.lead, checked: true }).expect(200)).body as PeriodStateDto;
    expect(p1.leads.find((l) => l.id === emp.lead)?.checked).toBe(true);
    const p2 = (await post(a, `/api/v1/hr/periods/${OLD}/confirm-absent`, { keys: [`${emp.a}|${OLD}-03`] }).expect(200)).body as PeriodStateDto;
    expect(p2.confirmedAbsent).toContain(`${emp.a}|${OLD}-03`);
    const closed = (await post(a, `/api/v1/hr/periods/${OLD}/close`).expect(200)).body as PeriodStateDto;
    expect(closed.closed).toBe(true);
    await post(a, '/api/v1/hr/attendance/fix', { employeeId: emp.a, date: `${OLD}-05`, kind: 'IN', time: '08:00', reason: 'Telat input' }).expect(409);
    await post(a, `/api/v1/hr/periods/${OLD}/close`).expect(409);
    const k = await loginAs(app, user('a'), PW);
    await k.agent.get(`/api/v1/hr/attendance/recap/${OLD}`).expect(403);
  });
});
