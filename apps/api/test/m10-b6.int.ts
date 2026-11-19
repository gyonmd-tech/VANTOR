/** M10 B6: leave types, the leave ledger, leave/overtime/data-change requests, two-step approval, profile "Cuti". */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { hash } from '@node-rs/argon2';
import { uuidv7 } from '@vantor/domain-kit';
import type { AttendanceDayDto, HrEmployeeRowDto, HrRequestDto, LeaveBalanceDto, LeaveTypeDto, ShiftDto } from '@vantor/contracts';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import { HrCrypto } from '../src/modules/hr/sensitive.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let companyId = '';
let branchId = '';
const RUN = `B6${Date.now().toString(36).toUpperCase().slice(-5)}`;
const PW = 'Test-Hr-Password-1';
const user = (k: string) => `${k}.${RUN.toLowerCase()}`;
const emp = { lead: '', a: '', b: '' };
const users = { b: '' };
const lt = { annual: '', sick: '', izin: '' };
type S = Awaited<ReturnType<typeof loginAs>>;

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const plus = (s: string, n: number) => ymd(new Date(Date.parse(`${s}T00:00:00Z`) + n * 86_400_000));
const today = ymd(new Date(Date.now() + 7 * 3_600_000));
const S0 = plus(today, 10);

async function person(key: keyof typeof emp, roleCode: string, depId: string, posId: string) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const userId = uuidv7();
  await prisma.user.create({ data: { id: userId, companyId, username: user(key), fullName: `Uji ${key}`, passwordHash: await hash(PW), roles: { create: [{ roleId: role.id }] } } });
  const id = uuidv7();
  await prisma.hrEmployee.create({
    data: { id, companyId, code: `${RUN}-${key}`, name: `Uji ${key} ${RUN}`, gender: 'P', birthDate: new Date('1992-01-01'), phone: '081100000', branchId, departmentId: depId, positionId: posId, employmentType: 'PKWTT', joinDate: new Date('2024-01-01'), userId, supervisorId: key === 'lead' ? null : emp.lead, methods: ['HP'] },
  });
  const crypto = app.get(HrCrypto);
  await prisma.hrEmployeeSensitive.create({ data: { employeeId: id, companyId, nikEnc: crypto.seal(`3275${Date.now()}`.slice(0, 16)), nikHash: crypto.nikHash(`${RUN}${key}`), bankName: 'BCA', bankAccountEnc: crypto.seal('1234567890'), addressEnc: crypto.seal('Jl. Lama No. 1, Bekasi'), ptkp: 'TK/0' } });
  emp[key] = id;
  if (key === 'b') users.b = userId;
}
const post = (s: S, url: string, body: object = {}) => s.agent.post(url).set('x-csrf-token', s.csrf).send(body);
const put = (s: S, url: string, body: object) => s.agent.put(url).set('x-csrf-token', s.csrf).send(body);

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
  // The company's annual leave type (one per company: reuse it across runs).
  const types = (await a.agent.get('/api/v1/hr/leave-types').expect(200)).body as LeaveTypeDto[];
  lt.annual =
    types.find((x) => x.code === 'TAHUNAN')?.id ??
    ((await post(a, '/api/v1/hr/leave-types', { code: 'TAHUNAN', name: 'Cuti tahunan', quotaDays: 12, deductsAnnual: true, eligibleAfterMonths: 12, prorata: true, carryMax: 6, carryExpires: '03-31', allowHalfDay: true, noticeDays: 3, maxConsecutive: 6 }).expect(201)).body as LeaveTypeDto).id;
  lt.sick = types.find((x) => x.code === 'SAKIT')?.id ?? ((await post(a, '/api/v1/hr/leave-types', { code: 'SAKIT', name: 'Sakit', quotaDays: null }).expect(201)).body as LeaveTypeDto).id;
  lt.izin = ((await post(a, '/api/v1/hr/leave-types', { code: `IZIN_${RUN}`, name: 'Izin uji', quotaDays: 2, noticeDays: 0 }).expect(201)).body as LeaveTypeDto).id;

  const sh = ((await post(a, '/api/v1/hr/shifts', { code: RUN.slice(-6), name: 'Pagi', start: '07:00', end: '15:00' }).expect(201)).body as ShiftDto).id;
  for (let i = 0; i < 12; i += 1) await put(a, '/api/v1/hr/schedule', { employeeId: emp.a, date: plus(S0, i), shiftId: sh }).expect(200);
  for (const d of [today, plus(today, 1)]) await put(a, '/api/v1/hr/schedule', { employeeId: emp.b, date: d, shiftId: sh }).expect(200);
  await post(a, '/api/v1/hr/schedule/publish').expect(200);
});
afterAll(async () => {
  await app?.close();
});

describe('HRD › Cuti & lembur di server (B6)', () => {
  it('jenis cuti: kode unik, hanya pengatur HRD; saldo dari buku besar (jatah prorata, dibawa, hangus)', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    await post(a, '/api/v1/hr/leave-types', { code: `IZIN_${RUN}`, name: 'Dobel', quotaDays: 1 }).expect(409);
    const k = await loginAs(app, user('a'), PW);
    await post(k, '/api/v1/hr/leave-types', { code: `X_${RUN}`, name: 'Tidak boleh', quotaDays: 1 }).expect(403);

    const bal = (await a.agent.get('/api/v1/hr/leave/ledger').query({ employeeId: emp.a }).expect(200)).body as LeaveBalanceDto;
    const kinds = bal.entries.map((e) => e.kind);
    expect(kinds).toContain('GRANT');
    // Joined 2024-01-01, eligible after 12 months: last year's prorata grant is 11 (months left
    // after January); 6 of it carries (5 lapse on 1 January), this year grants 12, and the carried
    // 6 lapse after 31 March when unused. Carried days are never counted twice.
    const y = Number(today.slice(0, 4));
    const lastYear = y - 1 === 2025 ? 11 : 12;
    const carried = Math.min(lastYear, 6);
    const expected = carried + 12 - (today.slice(5) > '03-31' ? carried : 0);
    expect(bal.balance).toBe(expected);
    expect(bal.entries.find((e) => e.kind === 'CARRY')?.amount).toBe(0);
    // Reading twice never grants twice.
    const again = (await a.agent.get('/api/v1/hr/leave/ledger').query({ employeeId: emp.a }).expect(200)).body as LeaveBalanceDto;
    expect(again.entries).toHaveLength(bal.entries.length);
    const mine = (await k.agent.get('/api/v1/absensi/leave/balance').expect(200)).body as LeaveBalanceDto;
    expect(mine.balance).toBe(bal.balance);
  });

  it('cuti ≤ 3 hari: atasan saja; saldo ditahan saat menunggu, dipakai saat disetujui; hari itu jadi CUTI', async () => {
    const k = await loginAs(app, user('a'), PW);
    const lead = await loginAs(app, user('lead'), PW);
    const before = ((await k.agent.get('/api/v1/absensi/leave/balance').expect(200)).body as LeaveBalanceDto).balance;
    const q = (await post(k, '/api/v1/absensi/requests/leave', { leaveTypeId: lt.annual, from: S0, to: plus(S0, 2), reason: 'Acara keluarga' }).expect(201)).body as HrRequestDto;
    expect(q.leave?.days).toBe(3);
    expect(q.steps.map((s) => [s.role, s.approverId])).toEqual([['ATASAN', emp.lead]]);
    const held = (await k.agent.get('/api/v1/absensi/leave/balance').expect(200)).body as LeaveBalanceDto;
    expect(held).toMatchObject({ balance: before, pending: -3, afterPending: before - 3 });
    await post(k, '/api/v1/absensi/requests/leave', { leaveTypeId: lt.annual, from: plus(S0, 1), to: plus(S0, 1) }).expect(409);
    await post(k, '/api/v1/absensi/requests/leave', { leaveTypeId: lt.annual, from: plus(today, 1), to: plus(today, 1) }).expect(422); // notice 3 days

    const done = (await post(lead, `/api/v1/absensi/requests/${q.id}/decide`, { decision: 'SETUJU' }).expect(200)).body as HrRequestDto;
    expect(done.status).toBe('DISETUJUI');
    const after = (await k.agent.get('/api/v1/absensi/leave/balance').expect(200)).body as LeaveBalanceDto;
    expect(after).toMatchObject({ balance: before - 3, pending: 0 });
    expect(after.entries.find((e) => e.requestId === q.id)?.kind).toBe('USE');
    const days = (await k.agent.get('/api/v1/absensi/days').query({ from: S0, to: plus(S0, 3) }).expect(200)).body as AttendanceDayDto[];
    expect(days.map((d) => d.status)).toEqual(['CUTI', 'CUTI', 'CUTI', 'BELUM_MULAI']);
  });

  it('cuti > 3 hari: atasan lalu HR; ditolak melepas saldo yang ditahan; saldo kurang ditolak', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const k = await loginAs(app, user('a'), PW);
    const lead = await loginAs(app, user('lead'), PW);
    const q = (await post(k, '/api/v1/absensi/requests/leave', { leaveTypeId: lt.annual, from: plus(S0, 3), to: plus(S0, 6) }).expect(201)).body as HrRequestDto;
    expect(q.steps.map((s) => s.role)).toEqual(['ATASAN', 'HR']);
    await post(lead, `/api/v1/absensi/requests/${q.id}/decide`, { decision: 'SETUJU' }).expect(200);
    await post(lead, `/api/v1/absensi/requests/${q.id}/decide`, { decision: 'SETUJU' }).expect(403); // HR's turn
    const hr = (await post(a, `/api/v1/hr/requests/${q.id}/decide`, { decision: 'SETUJU' }).expect(200)).body as HrRequestDto;
    expect(hr.status).toBe('DISETUJUI');

    const r = (await post(k, '/api/v1/absensi/requests/leave', { leaveTypeId: lt.annual, from: plus(S0, 7), to: plus(S0, 7) }).expect(201)).body as HrRequestDto;
    const pend = ((await k.agent.get('/api/v1/absensi/leave/balance').expect(200)).body as LeaveBalanceDto).pending;
    expect(pend).toBe(-1);
    await post(lead, `/api/v1/absensi/requests/${r.id}/decide`, { decision: 'TOLAK', note: 'Stok opname' }).expect(200);
    expect(((await k.agent.get('/api/v1/absensi/leave/balance').expect(200)).body as LeaveBalanceDto).pending).toBe(0);

    // HR adjusts the balance down; a leave bigger than what is left is refused, then restore it.
    const left = ((await k.agent.get('/api/v1/absensi/leave/balance').expect(200)).body as LeaveBalanceDto).afterPending;
    await post(a, '/api/v1/hr/leave/adjust', { employeeId: emp.a, leaveTypeId: lt.annual, amount: -left, note: 'uji saldo habis' }).expect(200);
    await post(a, '/api/v1/hr/leave/adjust', { employeeId: emp.a, leaveTypeId: lt.annual, amount: 1.25, note: 'bukan kelipatan' }).expect(400);
    await post(k, '/api/v1/absensi/requests/leave', { leaveTypeId: lt.annual, from: plus(S0, 8), to: plus(S0, 8) }).expect(422);
    await post(a, '/api/v1/hr/leave/adjust', { employeeId: emp.a, leaveTypeId: lt.annual, amount: left, note: 'kembalikan saldo uji' }).expect(200);
    // Two identical requests sent at the same moment: exactly one gets through (per-employee lock).
    const twin = { leaveTypeId: lt.annual, from: plus(S0, 9), to: plus(S0, 9) };
    const both = await Promise.all([post(k, '/api/v1/absensi/requests/leave', twin), post(k, '/api/v1/absensi/requests/leave', twin)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    await post(k, `/api/v1/absensi/requests/${(both.find((r) => r.status === 201)!.body as HrRequestDto).id}/cancel`).expect(200);
    // A type with its own yearly quota (2 days): a third day is refused.
    await post(k, '/api/v1/absensi/requests/leave', { leaveTypeId: lt.izin, from: plus(S0, 9), to: plus(S0, 11) }).expect(422);
  });

  it('HR mencatat sakit hari ini → disetujui langsung, profil berstatus Cuti sampai selesai', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const q = (await post(a, '/api/v1/hr/leave/record', { employeeId: emp.b, leaveTypeId: lt.sick, from: today, to: plus(today, 1), reason: 'Telepon pagi ini' }).expect(201)).body as HrRequestDto;
    expect(q.status).toBe('DISETUJUI');
    expect(q.employeeName).toBe(`Uji b ${RUN}`);
    const profile = await prisma.userProfile.findUnique({ where: { userId: users.b } });
    expect(profile?.workStatus).toBe('LEAVE');
    expect(profile && ymd(profile.statusUntil!)).toBe(plus(today, 1));
    const [d] = (await a.agent.get('/api/v1/hr/attendance/range').query({ employeeId: emp.b, from: today, to: today }).expect(200)).body as AttendanceDayDto[];
    expect(d!.status).toBe('SAKIT');
  });

  it('lembur: batas per hari, satu per tanggal; ubah data: HP langsung terlihat setelah HR setuju, alamat tersegel sampai disetujui', async () => {
    const a = await loginAs(app, 'admin', ADMIN_PASSWORD);
    const k = await loginAs(app, user('b'), PW);
    const ot = (await post(k, '/api/v1/absensi/requests/overtime', { date: plus(today, 1), start: '15:00', end: '17:00', reason: 'Bongkar barang datang' }).expect(201)).body as HrRequestDto;
    expect(ot.overtime?.minutes).toBe(120);
    expect(ot.steps.map((s) => s.role)).toEqual(['ATASAN']);
    await post(k, '/api/v1/absensi/requests/overtime', { date: plus(today, 1), start: '18:00', end: '19:00', reason: 'Lagi' }).expect(409);
    await post(k, '/api/v1/absensi/requests/overtime', { date: plus(today, 2), start: '08:00', end: '20:00', reason: 'Kepanjangan' }).expect(422);
    await post(a, `/api/v1/hr/requests/${ot.id}/remind`).expect(204);

    const phone = (await post(k, '/api/v1/absensi/requests/data', { field: 'Nomor HP', from: '081100000', to: '0812 9999 0000' }).expect(201)).body as HrRequestDto;
    expect(phone.steps.map((s) => s.role)).toEqual(['HR']);
    await post(a, `/api/v1/hr/requests/${phone.id}/remind`).expect(409); // waits for HR, not a supervisor
    const addr = (await post(k, '/api/v1/absensi/requests/data', { field: 'Alamat', to: 'Jl. Baru No. 9, RT 01/RW 02, Cikarang' }).expect(201)).body as HrRequestDto & Record<string, unknown>;
    expect(addr.data?.to).toBe('Cikarang (disamarkan)');
    expect(addr).not.toHaveProperty('sealed');
    expect(JSON.stringify(await prisma.hrRequest.findUnique({ where: { id: addr.id } }))).not.toContain('Jl. Baru');
    await post(k, '/api/v1/absensi/requests/data', { field: 'Alamat', to: 'Jl. Lain No. 3, Bekasi' }).expect(409);

    for (const id of [phone.id, addr.id]) await post(a, `/api/v1/hr/requests/${id}/decide`, { decision: 'SETUJU' }).expect(200);
    const me = (await k.agent.get('/api/v1/absensi/me').expect(200)).body as HrEmployeeRowDto;
    expect(me.phone).toBe('0812 9999 0000');
    expect(me.sensitive.address).toBe('Jl. Baru No. 9, RT 01/RW 02, Cikarang');
    const list = (await a.agent.get('/api/v1/hr/requests').query({ kind: 'DATA' }).expect(200)).body as (HrRequestDto & Record<string, unknown>)[];
    expect(list.every((r) => !('sealed' in r) && !('plain' in r))).toBe(true);

    // Colleagues for a swap: names and jobs only.
    const mates = (await k.agent.get('/api/v1/absensi/colleagues').expect(200)).body as HrEmployeeRowDto[];
    const mate = mates.find((m) => m.id === emp.a)!;
    expect(mate.name).toBe(`Uji a ${RUN}`);
    expect(mate).toMatchObject({ phone: '', email: null, birthDate: '' });
    expect(mate.sensitive.nik).toBe('');
    // My own row carries my annual balance from the ledger.
    expect(typeof me.annualLeft).toBe('number');
    await k.agent.get('/api/v1/hr/employees').expect(403);
  });
});
