/** M11 HRD-2 Penggajian (C2–C4): settings, profiles, monthly & weekly runs, approval, journals, payments. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { hash } from '@node-rs/argon2';
import { uuidv7 } from '@vantor/domain-kit';
import type { GradeDto, PayPaymentDto, PayProfileDto, PayrollSettings, RunDetailDto, RunDto, TaxTableDto } from '@vantor/contracts';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import { OutboxService } from '../src/platform/outbox/outbox.service.js';
import { HrCrypto } from '../src/modules/hr/sensitive.js';
import { ensureDefaultRules, PayrollSetupService } from '../src/modules/payroll/setup.js';
import { fallbackWorkdays } from '../src/modules/hr/public/payroll.facade.js';
import { monthEnd } from '../src/modules/payroll/runs.service.js';
import { AssistantToolRegistry } from '../src/platform/assistant/tool-registry.js';
import type { Actor } from '../src/platform/auth/actor.js';
import { P, type MySlipDetailDto, type MySlipsDto } from '@vantor/contracts';

let app: NestExpressApplication;
let prisma: PrismaService;
let companyId = '';
let branchId = '';
const RUN = `PY${Date.now().toString(36).toUpperCase().slice(-5)}`;
const PW = 'Test-Payroll-Password-1';
const user = (k: string) => `${k}.${RUN.toLowerCase()}`;
// A long-gone month (never December, so no annual settlement) that no other test closes.
const YEAR = 1880 + (Date.now() % 60);
const MONTH = `${YEAR}-${String(1 + (Math.floor(Date.now() / 1000) % 11)).padStart(2, '0')}`;
const FROM = `${MONTH}-01`;
const emp = { a: '', b: '', c: '' };
type S = Awaited<ReturnType<typeof loginAs>>;
let admin: S;
let hrd: S;
let fin: S;
let staff: S;
let gradeId = '';
let dailyGradeId = '';
let runId = '';
let cashAccountId = '';

const post = (s: S, url: string, body: object = {}) => s.agent.post(url).set('x-csrf-token', s.csrf).send(body);
const put = (s: S, url: string, body: object) => s.agent.put(url).set('x-csrf-token', s.csrf).send(body);
const flush = async () => {
  while ((await app.get(OutboxService).processBatch()) > 0) {
    /* drain */
  }
};

async function login(key: string, roleCode: string): Promise<S> {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  await prisma.user.create({ data: { id: uuidv7(), companyId, username: user(key), fullName: `Uji ${key}`, passwordHash: await hash(PW), roles: { create: [{ roleId: role.id }] }, branches: { create: [{ branchId }] } } });
  return loginAs(app, user(key), PW);
}

async function person(key: keyof typeof emp, type: string, depId: string, posId: string, sensitive: { ptkp: string; bank: string | null } | null) {
  const id = uuidv7();
  await prisma.hrEmployee.create({ data: { id, companyId, code: `${RUN}-${key}`, name: `Uji ${key} ${RUN}`, gender: 'L', birthDate: new Date('1860-01-01'), phone: '0811', branchId, departmentId: depId, positionId: posId, employmentType: type, joinDate: new Date(`${FROM}T00:00:00Z`), methods: ['HP'] } });
  if (sensitive) {
    const c = app.get(HrCrypto);
    const nik = `3275${String(Date.now()).slice(-8)}${String(Object.keys(emp).indexOf(key)).padStart(4, '0')}`;
    await prisma.hrEmployeeSensitive.create({ data: { employeeId: id, companyId, nikEnc: c.seal(nik), nikHash: c.nikHash(nik), bankName: sensitive.bank ? 'BCA' : '', bankAccountEnc: c.seal(sensitive.bank ?? ''), addressEnc: c.seal('Jl. Uji'), ptkp: sensitive.ptkp } });
  }
  emp[key] = id;
}

const BPJS = { kesehatan: true, jht: true, jkk: true, jkm: true, jp: true, risk: 'SANGAT_RENDAH' };

beforeAll(async () => {
  const t = await createTestApp();
  app = t.app;
  prisma = t.prisma;
  companyId = t.seeded.companyId;
  await prisma.companyModule.deleteMany({ where: { companyId } });
  await app.get(PayrollSetupService).setupCompany(companyId);
  branchId = (await prisma.branch.findFirstOrThrow({ where: { companyId } })).id;
  const depId = uuidv7();
  await prisma.hrDepartment.create({ data: { id: depId, companyId, code: RUN, name: `Toko ${RUN}` } });
  const posId = uuidv7();
  await prisma.hrPosition.create({ data: { id: posId, companyId, departmentId: depId, name: 'Kasir', level: 'Staf' } });
  await person('a', 'PKWTT', depId, posId, { ptkp: 'TK/0', bank: '1234567890' });
  await person('b', 'PKWTT', depId, posId, { ptkp: 'K/1', bank: null });
  await person('c', 'HARIAN', depId, posId, null);
  admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
  hrd = await login('hrd', 'MANAJER_HRD');
  fin = await login('fin', 'FINANCE_MANAGER');
  staff = await login('staff', 'STAF_HRD');
  cashAccountId = (await prisma.cashAccount.findFirstOrThrow({ where: { companyId, kind: 'BANK', isActive: true } })).id;
});
afterAll(async () => {
  await app?.close();
});

describe('Penggajian › pengaturan & profil (C2)', () => {
  it('aturan bawaan dan tarif 2026 tersedia; hanya pengatur yang boleh mengubah', async () => {
    const s = (await hrd.agent.get('/api/v1/payroll/settings').expect(200)).body as PayrollSettings;
    expect(s.absentDivisor).toBeGreaterThanOrEqual(0);
    await put(staff, '/api/v1/payroll/settings', s).expect(403);
    await put(hrd, '/api/v1/payroll/settings', { ...s, absentDivisor: 25, latePerMinute: '1000.00', netFloorPct: 60, varianceAlertPct: 15, workWeek: 6, fullDaysWhenUnscheduled: false }).expect(200);
    const tables = (await hrd.agent.get('/api/v1/payroll/tax-tables').expect(200)).body as TaxTableDto[];
    expect(tables.map((x) => x.version)).toContain('2026-01-01');
  });

  it('golongan: bulanan wajib punya POKOK; kode tidak boleh dobel', async () => {
    await post(hrd, '/api/v1/payroll/grades', { code: RUN.slice(-6), name: 'Tanpa pokok', frequency: 'MONTHLY', taxMethod: 'GROSS', components: [{ code: 'MAKAN', label: 'Uang makan', kind: 'PER_DAY', amount: '25000.00' }] }).expect(422);
    const g = (await post(hrd, '/api/v1/payroll/grades', { code: RUN.slice(-6), name: `Staf ${RUN}`, frequency: 'MONTHLY', taxMethod: 'GROSS', components: [{ code: 'POKOK', label: 'Gaji pokok', kind: 'FIXED', amount: '4000000.00' }, { code: 'MAKAN', label: 'Uang makan', kind: 'PER_DAY', amount: '25000.00' }] }).expect(201)).body as GradeDto;
    gradeId = g.id;
    await post(hrd, '/api/v1/payroll/grades', { code: RUN.slice(-6), name: 'Dobel', frequency: 'MONTHLY', taxMethod: 'GROSS', components: [{ code: 'POKOK', label: 'Gaji pokok', kind: 'FIXED', amount: '1.00' }] }).expect(409);
    dailyGradeId = ((await post(hrd, '/api/v1/payroll/grades', { code: `H${RUN.slice(-5)}`, name: `Harian ${RUN}`, frequency: 'WEEKLY', taxMethod: 'GROSS', components: [] }).expect(201)).body as GradeDto).id;
  });

  it('profil gaji tersimpan tersegel; nominal disembunyikan dari yang tidak berhak', async () => {
    const base = { effectiveFrom: FROM, gradeId, frequency: 'MONTHLY', taxMethod: 'GROSS', dailyWage: null, overrides: {}, bpjs: BPJS, reason: 'Gaji awal' };
    const pa = (await post(hrd, '/api/v1/payroll/profiles', { ...base, employeeId: emp.a, basic: '4800000.00' }).expect(201)).body as PayProfileDto;
    expect(pa.basic).toBe('4800000.00');
    await post(hrd, '/api/v1/payroll/profiles', { ...base, employeeId: emp.b, basic: '7000000.00' }).expect(201);
    await post(hrd, '/api/v1/payroll/profiles', { ...base, employeeId: emp.c, gradeId: dailyGradeId, frequency: 'WEEKLY', basic: null, dailyWage: '150000.00' }).expect(201);
    const row = await prisma.payProfile.findFirstOrThrow({ where: { employeeId: emp.a } });
    expect(row.amountsEnc).not.toContain('4800000');
    const seen = (await staff.agent.get(`/api/v1/payroll/profiles/${emp.a}`).expect(200)).body as PayProfileDto[];
    expect(seen[0]!.basic).toBeNull();
  });
});

describe('Penggajian › aturan approval bawaan', () => {
  it('dibuat per tahap sekali; tahap yang dihapus admin tidak muncul lagi', async () => {
    const id = uuidv7();
    await prisma.company.create({ data: { id, code: `PY${RUN.slice(-6)}`, name: `Uji aturan ${RUN}` } });
    expect(await prisma.tx((tx) => ensureDefaultRules(tx, id))).toBe(true);
    const rules = await prisma.approvalRule.findMany({ where: { companyId: id, docType: 'PAYROLL' }, orderBy: { level: 'asc' } });
    expect(rules.map((r) => r.level)).toEqual([1, 2, 3]);
    expect(await prisma.tx((tx) => ensureDefaultRules(tx, id))).toBe(false);
    await prisma.approvalRule.delete({ where: { id: rules[2]!.id } });
    await prisma.tx((tx) => ensureDefaultRules(tx, id));
    expect(await prisma.approvalRule.count({ where: { companyId: id, docType: 'PAYROLL' } })).toBe(2);
    await prisma.approvalRule.deleteMany({ where: { companyId: id } });
    await prisma.setting.deleteMany({ where: { companyId: id } });
    await prisma.company.delete({ where: { id } });
  });
});

describe('Penggajian › siklus bulanan (C3)', () => {
  it('belum bisa dibuat sebelum HRD menutup periode absensi', async () => {
    await prisma.hrPeriod.deleteMany({ where: { companyId, month: MONTH } });
    await post(hrd, '/api/v1/payroll/runs', { kind: 'BULANAN', month: MONTH }).expect(409);
    await prisma.hrPeriod.create({ data: { companyId, month: MONTH, closedAt: new Date() } });
  });

  it('menghitung slip dari profil, golongan, dan tarif; harian tidak ikut siklus bulanan', async () => {
    await prisma.payRun.deleteMany({ where: { companyId, kind: 'BULANAN', periodFrom: new Date(`${FROM}T00:00:00Z`), status: 'DRAF' } });
    const r = (await post(hrd, '/api/v1/payroll/runs', { kind: 'BULANAN', month: MONTH }).expect(201)).body as RunDetailDto;
    runId = r.id;
    expect(r.no).toBe(`GJ-${MONTH}`);
    expect(r.status).toBe('DRAF');
    const a = r.lines.find((l) => l.employeeId === emp.a)!;
    // 4,8 jt pokok; no schedule → no per-day meal; BPJS 4% employee; taxable 5.017.920 → TER A 0%.
    expect(a.amounts).toMatchObject({ earnings: '4800000.00', bpjsEmployee: '192000.00', bpjsEmployer: '491520.00', pph21: '0.00', net: '4608000.00' });
    expect(a.checks).toContain('KARYAWAN_BARU');
    const b = r.lines.find((l) => l.employeeId === emp.b)!;
    expect(b.checks).toContain('REKENING_KOSONG');
    expect(Number(b.amounts!.pph21)).toBeGreaterThan(0);
    expect(r.lines.some((l) => l.employeeId === emp.c)).toBe(false);
    await post(hrd, '/api/v1/payroll/runs', { kind: 'BULANAN', month: MONTH }).expect(409);
    const line = await prisma.payRunLine.findUniqueOrThrow({ where: { runId_employeeId: { runId, employeeId: emp.a } } });
    expect(line.dataEnc).not.toContain('4608000');
  });

  it('staf tanpa jadwal: uang makan dihitung dari hari kerja kalender bila aturannya aktif (TD-71)', async () => {
    const cur = (await hrd.agent.get('/api/v1/payroll/settings').expect(200)).body as PayrollSettings;
    await put(hrd, '/api/v1/payroll/settings', { ...cur, fullDaysWhenUnscheduled: true }).expect(200);
    const on = (await post(hrd, `/api/v1/payroll/runs/${runId}/recalculate`).expect(201)).body as RunDetailDto;
    const days = fallbackWorkdays(FROM, monthEnd(MONTH), 6, new Set()).length;
    const a = on.lines.find((l) => l.employeeId === emp.a)!;
    expect(a.lines!.find((x) => x.code === 'MAKAN')?.amount).toBe(`${25_000 * days}.00`);
    expect(a.warnings.join(' ')).toContain('Tanpa jadwal');
    await put(hrd, '/api/v1/payroll/settings', { ...cur, fullDaysWhenUnscheduled: false }).expect(200);
    const off = (await post(hrd, `/api/v1/payroll/runs/${runId}/recalculate`).expect(201)).body as RunDetailDto;
    expect(off.lines.find((l) => l.employeeId === emp.a)!.amounts!.net).toBe('4608000.00');
    expect(off.approverGaps).toEqual([]);
  });

  it('staf HRD melihat siklus tanpa nominal per orang', async () => {
    const r = (await staff.agent.get(`/api/v1/payroll/runs/${runId}`).expect(200)).body as RunDetailDto;
    expect(r.amountsVisible).toBe(false);
    expect(r.lines.every((l) => l.amounts === null && l.lines === null)).toBe(true);
    const list = (await staff.agent.get('/api/v1/payroll/runs').expect(200)).body as RunDto[];
    expect(list.some((x) => x.id === runId)).toBe(true);
  });

  it('penyesuaian bonus kena pajak menaikkan gaji bersih, dan bisa dihapus', async () => {
    const r = (await post(hrd, `/api/v1/payroll/runs/${runId}/adjustments`, { employeeId: emp.a, code: 'BONUS', label: 'Bonus target', amount: '1000000', taxable: true, reason: 'Target tercapai' }).expect(201)).body as RunDetailDto;
    const a = r.lines.find((l) => l.employeeId === emp.a)!;
    // taxable 6.017.920 → TER A 0,75% = 45.134.
    expect(a.amounts!.pph21).toBe('45134.00');
    expect(a.amounts!.net).toBe(String(4608000 + 1000000 - 45134) + '.00');
    const adj = (await hrd.agent.get(`/api/v1/payroll/runs/${runId}/adjustments`).expect(200)).body as { id: string }[];
    const back = (await hrd.agent.delete(`/api/v1/payroll/runs/${runId}/adjustments/${adj[0]!.id}`).set('x-csrf-token', hrd.csrf).expect(200)).body as RunDetailDto;
    expect(back.lines.find((l) => l.employeeId === emp.a)!.amounts!.net).toBe('4608000.00');
  });
});

describe('Penggajian › persetujuan & jurnal (C4)', () => {
  it('baris bertanda wajib dicek sebelum diajukan', async () => {
    await post(staff, `/api/v1/payroll/runs/${runId}/submit`).expect(409);
    const r = (await staff.agent.get(`/api/v1/payroll/runs/${runId}`).expect(200)).body as RunDetailDto;
    for (const l of r.lines.filter((x) => x.checks.length)) await post(staff, `/api/v1/payroll/runs/${runId}/lines/${l.employeeId}/check`, { checked: true }).expect(204);
  });

  it('staf mengajukan → Manajer HRD lalu Keuangan menyetujui → jurnal beban gaji ↔ utang', async () => {
    const w = (await post(staff, `/api/v1/payroll/runs/${runId}/submit`).expect(201)).body as RunDetailDto;
    expect(w.status).toBe('MENUNGGU_PERSETUJUAN');
    // Pulled back: the approval request is cancelled and the run is a draft again.
    expect(((await post(staff, `/api/v1/payroll/runs/${runId}/withdraw`).expect(201)).body as RunDetailDto).status).toBe('DRAF');
    expect(await prisma.approvalRequest.count({ where: { docType: 'PAYROLL', docId: runId, status: 'PENDING' } })).toBe(0);
    // Withdrawn by the requester in the shared Approval inbox: the run follows (TD-76).
    await post(staff, `/api/v1/payroll/runs/${runId}/submit`).expect(201);
    const pending = await prisma.approvalRequest.findFirstOrThrow({ where: { docType: 'PAYROLL', docId: runId, status: 'PENDING' } });
    await post(staff, `/api/v1/approvals/${pending.id}/cancel`).expect((r) => expect(r.status).toBeLessThan(300));
    await flush();
    expect(((await staff.agent.get(`/api/v1/payroll/runs/${runId}`).expect(200)).body as RunDetailDto).status).toBe('DRAF');
    const s = (await post(staff, `/api/v1/payroll/runs/${runId}/submit`).expect(201)).body as RunDetailDto;
    expect(s.status).toBe('MENUNGGU_PERSETUJUAN');
    await post(hrd, `/api/v1/payroll/runs/${runId}/recalculate`).expect(409);
    for (const who of [hrd, fin]) {
      const req = await prisma.approvalRequest.findFirstOrThrow({ where: { docType: 'PAYROLL', docId: runId, status: 'PENDING' } });
      await post(who, `/api/v1/approvals/${req.id}/decide`, { decision: 'APPROVE' }).expect(200);
      await flush();
    }
    const r = (await hrd.agent.get(`/api/v1/payroll/runs/${runId}`).expect(200)).body as RunDetailDto;
    expect(r.status).toBe('DISETUJUI');
    const j = await prisma.journalEntry.findFirstOrThrow({ where: { sourceId: runId }, include: { lines: true } });
    const dr = j.lines.reduce((x, l) => x + Number(l.debit), 0);
    const cr = j.lines.reduce((x, l) => x + Number(l.credit), 0);
    expect(dr).toBeCloseTo(cr, 2);
    const payable = await prisma.accountMapping.findFirstOrThrow({ where: { companyId, key: 'SALARY_PAYABLE' } });
    const owed = j.lines.filter((l) => l.accountId === payable.accountId).reduce((x, l) => x + Number(l.credit) - Number(l.debit), 0);
    expect(owed).toBeCloseTo(Number(r.totals.net), 2);
    // Expense lines name the department (TD-72).
    expect(j.lines.some((l) => l.memo === `Dept. Toko ${RUN}` && Number(l.debit) > 0)).toBe(true);
  });
});

describe('Penggajian › pembayaran (C4)', () => {
  let stage1 = '';
  it('transfer ditolak bila ada yang belum punya rekening; file bank berisi rekening', async () => {
    await post(fin, `/api/v1/payroll/runs/${runId}/payments`, { employeeIds: [emp.b], date: FROM.replace(/-01$/, '-28'), cashAccountId, method: 'TRANSFER' }).expect(422);
    const p = (await post(fin, `/api/v1/payroll/runs/${runId}/payments`, { employeeIds: [emp.a], date: `${MONTH}-28`, cashAccountId, method: 'TRANSFER' }).expect(201)).body as PayPaymentDto[];
    stage1 = p[0]!.id;
    expect(p[0]!.items[0]).toMatchObject({ employeeId: emp.a, amount: '4608000.00', status: 'TERTUNDA', accountMasked: '•••• 7890' });
    const f = await fin.agent.get(`/api/v1/payroll/payments/${stage1}/file?format=BCA`).expect(200);
    expect(f.headers['content-type']).toContain('text/csv');
    expect(f.text).toContain('1234567890');
    expect(f.text).toContain('4608000');
    await post(fin, `/api/v1/payroll/runs/${runId}/payments`, { employeeIds: [emp.a], date: `${MONTH}-28`, cashAccountId, method: 'TUNAI' }).expect(409);
  });

  it('gagal → bisa dibayar ulang; semua dibayar → status Dibayar, jurnal pelunasan, lalu ditutup', async () => {
    await post(fin, `/api/v1/payroll/payments/${stage1}/mark`, { employeeIds: [emp.a], status: 'GAGAL' }).expect(422);
    await post(fin, `/api/v1/payroll/payments/${stage1}/mark`, { employeeIds: [emp.a], status: 'GAGAL', reason: 'Rekening tidak aktif' }).expect(201);
    // Everyone still unpaid (incl. A after the failure) in a cash stage.
    const p = (await post(fin, `/api/v1/payroll/runs/${runId}/payments`, { employeeIds: [], date: `${MONTH}-28`, cashAccountId, method: 'TUNAI' }).expect(201)).body as PayPaymentDto[];
    const s2 = p.find((x) => x.stage === 2)!;
    expect(s2.items.map((i) => i.employeeId)).toEqual(expect.arrayContaining([emp.a, emp.b]));
    const first = (await post(fin, `/api/v1/payroll/payments/${s2.id}/mark`, { employeeIds: [emp.a], status: 'DIBAYAR' }).expect(201)).body as PayPaymentDto[];
    expect(first.find((x) => x.id === s2.id)!.items.find((i) => i.employeeId === emp.a)!.status).toBe('DIBAYAR');
    expect(((await fin.agent.get(`/api/v1/payroll/runs/${runId}`).expect(200)).body as RunDetailDto).status).toBe(s2.items.length > 1 ? 'DIBAYAR_SEBAGIAN' : 'DIBAYAR');
    const rest = s2.items.filter((i) => i.employeeId !== emp.a).map((i) => i.employeeId);
    if (rest.length) await post(fin, `/api/v1/payroll/payments/${s2.id}/mark`, { employeeIds: rest, status: 'DIBAYAR' }).expect(201);
    await flush();
    const r = (await fin.agent.get(`/api/v1/payroll/runs/${runId}`).expect(200)).body as RunDetailDto;
    expect(r.status).toBe('DIBAYAR');
    const journals = await prisma.journalEntry.findMany({ where: { sourceId: s2.id }, include: { lines: true } });
    expect(journals.length).toBeGreaterThan(0);
    const payable = await prisma.accountMapping.findFirstOrThrow({ where: { companyId, key: 'SALARY_PAYABLE' } });
    const settled = journals.flatMap((j) => j.lines).filter((l) => l.accountId === payable.accountId).reduce((x, l) => x + Number(l.debit), 0);
    expect(settled).toBeCloseTo(Number(r.totals.net), 2);
    const closed = (await post(fin, `/api/v1/payroll/runs/${runId}/close`).expect(201)).body as RunDetailDto;
    expect(closed.status).toBe('DITUTUP');
  });
});

describe('Penggajian › slip di Absensi & Asisten AI (C6)', () => {
  let me: S;
  beforeAll(async () => {
    me = await login('slip', 'KARYAWAN');
    const u = await prisma.user.findUniqueOrThrow({ where: { username: user('slip') } });
    await prisma.hrEmployee.update({ where: { id: emp.a }, data: { userId: u.id } });
  });

  it('slip muncul setelah dibayar; nominal hanya dengan PIN; PIN salah dihitung', async () => {
    const l = (await me.agent.get('/api/v1/absensi/slips').expect(200)).body as MySlipsDto;
    expect(l.hasPin).toBe(false);
    const slip = l.slips.find((x) => x.runId === runId)!;
    expect(slip).toMatchObject({ no: `GJ-${MONTH}`, isNew: true });
    expect(JSON.stringify(l)).not.toContain('4608000');
    await me.agent.post(`/api/v1/absensi/slips/${runId}/open`).set('x-csrf-token', me.csrf).send({ pin: '482915' }).expect(422);
    await put(me, '/api/v1/absensi/slips/pin', { pin: '111111' }).expect(422);
    await put(me, '/api/v1/absensi/slips/pin', { pin: '482915' }).expect(204);
    await put(me, '/api/v1/absensi/slips/pin', { pin: '730184' }).expect(422); // changing needs the current PIN
    const wrong = await me.agent.post(`/api/v1/absensi/slips/${runId}/open`).set('x-csrf-token', me.csrf).send({ pin: '000001' }).expect(422);
    expect(JSON.stringify(wrong.body)).toContain('Sisa 4');
    const d = (await me.agent.post(`/api/v1/absensi/slips/${runId}/open`).set('x-csrf-token', me.csrf).send({ pin: '482915' }).expect(200)).body as MySlipDetailDto;
    expect(d).toMatchObject({ net: '4608000.00', bank: 'BCA •••• 7890', isNew: true });
    expect(d.lines.some((x) => x.kind === 'EMPLOYER')).toBe(false);
    expect(((await me.agent.get('/api/v1/absensi/slips').expect(200)).body as MySlipsDto).slips.find((x) => x.runId === runId)!.isNew).toBe(false);
    // Someone else's run id (not paid to them) is not found.
    await me.agent.post(`/api/v1/absensi/slips/${uuidv7()}/open`).set('x-csrf-token', me.csrf).send({ pin: '482915' }).expect(404);
  });

  it('HR mereset PIN yang lupa; karyawan biasa tidak bisa', async () => {
    await me.agent.delete(`/api/v1/payroll/slip-pins/${emp.a}`).set('x-csrf-token', me.csrf).expect(403);
    await hrd.agent.delete(`/api/v1/payroll/slip-pins/${emp.a}`).set('x-csrf-token', hrd.csrf).expect(204);
    expect(((await me.agent.get('/api/v1/absensi/slips').expect(200)).body as MySlipsDto).hasPin).toBe(false);
  });

  it('Asisten AI: biaya gaji hanya agregat; slip_saya tanpa nominal', async () => {
    const reg = app.get(AssistantToolRegistry);
    const byName = new Map(reg.forActor(new Set([P.payroll.view, P.attendance.self])).map((t) => [t.name, t]));
    const actor = (userId: string, perms: string[]): Actor => ({ userId, companyId, username: 'x', fullName: 'X', roles: [], roleIds: [], permissions: new Set(perms), branchIds: [branchId], sessionId: 's', requestId: 'r', ip: null });
    const cost = await byName.get('biaya_gaji_periode')!.run(actor(uuidv7(), [P.payroll.view]), { bulan: MONTH });
    expect(cost.data).toMatchObject({ siklus: expect.any(String), jumlah_karyawan: expect.any(Number) });
    const names = (await prisma.hrEmployee.findMany({ where: { companyId }, select: { name: true } })).map((e) => e.name);
    const blob = JSON.stringify(cost.data);
    expect(names.some((n) => blob.includes(n))).toBe(false);
    const u = await prisma.user.findUniqueOrThrow({ where: { username: user('slip') } });
    const mine = await byName.get('slip_saya')!.run(actor(u.id, [P.attendance.self]), {});
    expect(mine.data).toMatchObject({ jumlah_slip: expect.any(Number) });
    expect(JSON.stringify(mine.data)).not.toContain('4608000');
    expect(reg.forActor(new Set([P.attendance.self])).map((t) => t.name)).not.toContain('biaya_gaji_periode');
  });
});

describe('Penggajian › siklus mingguan (C3)', () => {
  it('pekerja harian dihitung per minggu, tanpa menunggu tutup periode', async () => {
    const monday = (() => {
      const d = new Date(`${FROM}T00:00:00Z`);
      while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
      return d.toISOString().slice(0, 10);
    })();
    await prisma.payRun.deleteMany({ where: { companyId, kind: 'MINGGUAN', periodFrom: new Date(`${monday}T00:00:00Z`), status: 'DRAF' } });
    const r = (await post(hrd, '/api/v1/payroll/runs', { kind: 'MINGGUAN', weekStart: monday }).expect(201)).body as RunDetailDto;
    expect(r.kind).toBe('MINGGUAN');
    expect(r.lines.some((l) => l.employeeId === emp.c)).toBe(true);
    expect(r.lines.some((l) => l.employeeId === emp.a)).toBe(false);
    await hrd.agent.delete(`/api/v1/payroll/runs/${r.id}`).set('x-csrf-token', hrd.csrf).expect(204);
  });

  it('karyawan biasa tidak bisa membuka Penggajian', async () => {
    const k = await login('karyawan', 'KARYAWAN');
    await k.agent.get('/api/v1/payroll/runs').expect(403);
  });
});
