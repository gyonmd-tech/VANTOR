/** M11 v0.12.3: THR per holiday & religion, bonus rules, preview, bonus runs and bonus into a monthly run, TER difference, journal. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { hash } from '@node-rs/argon2';
import { uuidv7 } from '@vantor/domain-kit';
import { pph21Ter } from '@vantor/payroll-core';
import type { BonusPreviewDto, BonusRuleDto, GradeDto, RunDetailDto, ThrProposalDto } from '@vantor/contracts';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import { OutboxService } from '../src/platform/outbox/outbox.service.js';
import { PayrollSetupService } from '../src/modules/payroll/setup.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let companyId = '';
let branchId = '';
const RUN = `TB${Date.now().toString(36).toUpperCase().slice(-5)}`;
const PW = 'Test-Thr-Password-1';
const user = (k: string) => `${k}.${RUN.toLowerCase()}`;
// An old year nobody else uses (payroll 1880–1939, loans 1940–1989).
const YEAR = 1800 + (Date.now() % 70);
const emp = { a: '', b: '', c: '', d: '' };
type S = Awaited<ReturnType<typeof loginAs>>;
let admin: S;
let hrd: S;
let staff: S;
let fin: S;
let gradeCode = '';
const post = (s: S, url: string, body: object = {}) => s.agent.post(url).set('x-csrf-token', s.csrf).send(body);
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
const line = (r: RunDetailDto, id: string) => r.lines.find((l) => l.employeeId === id);

beforeAll(async () => {
  const t = await createTestApp();
  app = t.app;
  prisma = t.prisma;
  companyId = t.seeded.companyId;
  await prisma.companyModule.deleteMany({ where: { companyId } });
  await app.get(PayrollSetupService).setupCompany(companyId);
  branchId = (await prisma.branch.findFirstOrThrow({ where: { companyId } })).id;
  const depId = uuidv7();
  await prisma.hrDepartment.create({ data: { id: depId, companyId, code: RUN, name: `Kantor ${RUN}` } });
  const posId = uuidv7();
  await prisma.hrPosition.create({ data: { id: posId, companyId, departmentId: depId, name: 'Staf', level: 'Staf' } });
  const people: [keyof typeof emp, string | null, string][] = [
    ['a', 'ISLAM', `${YEAR - 5}-01-01`],
    ['b', 'ISLAM', `${YEAR}-01-10`],
    ['c', 'KRISTEN', `${YEAR - 5}-01-01`],
    ['d', null, `${YEAR - 5}-01-01`],
  ];
  for (const [k, religion, join] of people) {
    const id = uuidv7();
    await prisma.hrEmployee.create({ data: { id, companyId, code: `${RUN}-${k}`, name: `Uji ${k} ${RUN}`, gender: 'L', birthDate: new Date('1780-01-01'), phone: '0811', branchId, departmentId: depId, positionId: posId, employmentType: 'PKWTT', religion, joinDate: new Date(`${join}T00:00:00Z`), methods: ['HP'] } });
    emp[k] = id;
  }
  for (const [date, name] of [
    [`${YEAR}-04-10`, `Idul Fitri ${YEAR} ${RUN}`],
    [`${YEAR}-04-20`, `Hari uji ${RUN}`],
  ] as const)
    await prisma.hrHoliday.upsert({ where: { companyId_date: { companyId, date: new Date(`${date}T00:00:00Z`) } }, create: { companyId, date: new Date(`${date}T00:00:00Z`), name, kind: 'NASIONAL' }, update: { name } });
  admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
  hrd = await login('hrd', 'MANAJER_HRD');
  staff = await login('staff', 'STAF_HRD');
  fin = await login('fin', 'FINANCE_MANAGER');
  gradeCode = RUN.slice(-6);
  const g = (await post(admin, '/api/v1/payroll/grades', { code: gradeCode, name: `Gol ${RUN}`, frequency: 'MONTHLY', taxMethod: 'GROSS', components: [{ code: 'POKOK', label: 'Gaji pokok', kind: 'FIXED', amount: '6000000.00' }, { code: 'TUNJ', label: 'Tunjangan jabatan', kind: 'FIXED', amount: '1000000.00' }] }).expect(201)).body as GradeDto;
  const nobpjs = { kesehatan: false, jht: false, jkk: false, jkm: false, jp: false, risk: 'SANGAT_RENDAH' };
  for (const k of ['a', 'b', 'c', 'd'] as const)
    await post(admin, '/api/v1/payroll/profiles', { employeeId: emp[k], effectiveFrom: k === 'b' ? `${YEAR}-01-10` : `${YEAR - 5}-01-01`, gradeId: g.id, frequency: 'MONTHLY', taxMethod: 'GROSS', basic: '6000000.00', dailyWage: null, overrides: {}, bpjs: nobpjs, reason: 'Uji' }).expect(201);
});
afterAll(async () => {
  await app?.close();
});

describe('THR (v0.12.3)', () => {
  let runId = '';
  it('agama tersimpan di data karyawan HRD', async () => {
    await admin.agent.patch(`/api/v1/hr/employees/${emp.d}`).set('x-csrf-token', admin.csrf).send({ religion: 'HINDU' }).expect(200);
    expect((await prisma.hrEmployee.findUniqueOrThrow({ where: { id: emp.d } })).religion).toBe('HINDU');
    await admin.agent.patch(`/api/v1/hr/employees/${emp.d}`).set('x-csrf-token', admin.csrf).send({ religion: null }).expect(200);
  });

  it('usulan THR: hari raya dalam 30 hari ke depan yang belum punya siklus', async () => {
    const today = new Date(Date.now() + 7 * 3_600_000);
    const soon = new Date(today.getTime() + (27 + (Date.now() % 3)) * 86_400_000).toISOString().slice(0, 10);
    // A holiday near today changes other tests' leave days: remove it (and leftovers of earlier runs) right after.
    await prisma.hrHoliday.deleteMany({ where: { companyId, name: { startsWith: 'Hari Raya Waisak TB' } } });
    await prisma.hrHoliday.upsert({ where: { companyId_date: { companyId, date: new Date(`${soon}T00:00:00Z`) } }, create: { companyId, date: new Date(`${soon}T00:00:00Z`), name: `Hari Raya Waisak ${RUN}`, kind: 'NASIONAL' }, update: { name: `Hari Raya Waisak ${RUN}` } });
    const p = (await hrd.agent.get('/api/v1/payroll/thr/proposals').expect(200)).body as ThrProposalDto[];
    const x = p.find((y) => y.holidayDate === soon)!;
    expect(x).toMatchObject({ religions: ['BUDDHA'], runId: null });
    expect(x.missingReligion).toBeGreaterThan(0);
    await prisma.hrHoliday.delete({ where: { companyId_date: { companyId, date: new Date(`${soon}T00:00:00Z`) } } });
  });

  it('siklus THR: hanya agama yang cocok; 1× upah, prorata masa kerja; PPh selisih TER', async () => {
    await post(staff, '/api/v1/payroll/runs', { kind: 'THR', holidayDate: `${YEAR}-04-20`, payDate: `${YEAR}-04-13` }).expect(422); // not a THR holiday
    const created = (await post(staff, '/api/v1/payroll/runs', { kind: 'THR', holidayDate: `${YEAR}-04-10`, payDate: `${YEAR}-04-03` }).expect(201)).body as RunDetailDto;
    runId = created.id;
    expect(created.no).toBe(`THR-${YEAR}-04-10`);
    expect(created.meta).toMatchObject({ religions: ['ISLAM'], payDate: `${YEAR}-04-03` });
    await post(staff, '/api/v1/payroll/runs', { kind: 'THR', holidayDate: `${YEAR}-04-10`, payDate: `${YEAR}-04-03` }).expect(409);
    const r = (await hrd.agent.get(`/api/v1/payroll/runs/${runId}`).expect(200)).body as RunDetailDto;
    expect(line(r, emp.c)).toBeUndefined();
    expect(line(r, emp.d)).toBeUndefined();
    const a = line(r, emp.a)!;
    expect(a.lines!.find((x) => x.code === 'THR')?.amount).toBe('7000000.00');
    // Regular month estimated from the profile (7 jt); THR 7 jt → TER(14 jt) − TER(7 jt).
    expect(a.amounts!.pph21).toBe(pph21Ter(14_000_000, 'A').tax.minus(pph21Ter(7_000_000, 'A').tax).toString());
    expect(a.amounts!.bpjsEmployee).toBe('0.00');
    // B joined 10 Jan, paid 3 Apr → 2 full months → 2/12 × 7 jt.
    expect(line(r, emp.b)!.lines!.find((x) => x.code === 'THR')?.amount).toBe('1166667.00');
  });

  it('disetujui → jurnal beban THR & bonus', async () => {
    const r = (await staff.agent.get(`/api/v1/payroll/runs/${runId}`).expect(200)).body as RunDetailDto;
    for (const l of r.lines.filter((x) => x.checks.length)) await post(staff, `/api/v1/payroll/runs/${runId}/lines/${l.employeeId}/check`, { checked: true }).expect(204);
    await post(staff, `/api/v1/payroll/runs/${runId}/submit`).expect(201);
    for (const who of [hrd, fin]) {
      const req = await prisma.approvalRequest.findFirstOrThrow({ where: { docType: 'PAYROLL', docId: runId, status: 'PENDING' } });
      await post(who, `/api/v1/approvals/${req.id}/decide`, { decision: 'APPROVE' }).expect(200);
      await flush();
    }
    const j = await prisma.journalEntry.findFirstOrThrow({ where: { sourceId: runId }, include: { lines: true } });
    const bonus = await prisma.accountMapping.findFirstOrThrow({ where: { companyId, key: 'BONUS_EXPENSE' } });
    const thrTotal = r.lines.length ? (await hrd.agent.get(`/api/v1/payroll/runs/${runId}`)).body.lines.reduce((x: number, l: { lines: { code: string; amount: string }[] }) => x + Number(l.lines.find((y) => y.code === 'THR')?.amount ?? 0), 0) : 0;
    expect(j.lines.filter((x) => x.accountId === bonus.accountId).reduce((x, l) => x + Number(l.debit), 0)).toBeCloseTo(thrTotal, 2);
    expect(j.entryDate.toISOString().slice(0, 10)).toBe(`${YEAR}-04-03`);
  });
});

describe('Bonus (v0.12.3)', () => {
  let multiple = '';
  let target = '';
  it('aturan bonus dibuat oleh pengatur; staf tidak boleh', async () => {
    await post(staff, '/api/v1/payroll/bonus-rules', { kind: 'MULTIPLE', name: 'Bonus tahunan', config: { multiples: { [gradeCode]: 1.5 }, minTenureMonths: 12 } }).expect(403);
    multiple = ((await post(hrd, '/api/v1/payroll/bonus-rules', { kind: 'MULTIPLE', name: `Bonus tahunan ${RUN}`, config: { multiples: { [gradeCode]: 1.5 }, minTenureMonths: 12 } }).expect(201)).body as BonusRuleDto).id;
    target = ((await post(hrd, '/api/v1/payroll/bonus-rules', { kind: 'TARGET', name: `Insentif target ${RUN}`, config: { note: '' } }).expect(201)).body as BonusRuleDto).id;
    await post(hrd, '/api/v1/payroll/bonus-rules', { kind: 'SALES', name: `Insentif salesman ${RUN}`, config: { group: 'SALESMAN', tiers: [{ from: 0, pct: 0 }, { from: 50_000_000, pct: 1 }] } }).expect(201);
  });

  it('pratinjau: × bulan gaji dengan masa kerja minimal; target per orang', async () => {
    const p = (await post(hrd, '/api/v1/payroll/bonus/preview', { ruleId: multiple, from: `${YEAR}-01-01`, to: `${YEAR}-03-31` }).expect(200)).body as BonusPreviewDto;
    expect(p.rows.find((r) => r.employeeId === emp.a)).toMatchObject({ amount: '9000000.00' });
    expect(p.rows.some((r) => r.employeeId === emp.b)).toBe(false);
    expect(p.skipped.some((s) => s.name.includes('Uji b'))).toBe(true);
    const masked = (await post(staff, '/api/v1/payroll/bonus/preview', { ruleId: multiple, from: `${YEAR}-01-01`, to: `${YEAR}-03-31` }).expect(200)).body as BonusPreviewDto;
    expect(masked.total).toBeNull();
    const t = (await post(hrd, '/api/v1/payroll/bonus/preview', { ruleId: target, from: `${YEAR}-01-01`, to: `${YEAR}-03-31`, targets: [{ employeeId: emp.c, amount: '500000' }] }).expect(200)).body as BonusPreviewDto;
    expect(t.rows).toEqual([expect.objectContaining({ employeeId: emp.c, amount: '500000.00' })]);
  });

  it('siklus BONUS dari aturan target; nilai target tersegel', async () => {
    await post(staff, '/api/v1/payroll/runs', { kind: 'BONUS', ruleId: target, from: `${YEAR}-01-01`, to: `${YEAR}-03-31`, payDate: `${YEAR}-04-25` }).expect(422);
    const r = (await post(staff, '/api/v1/payroll/runs', { kind: 'BONUS', ruleId: target, from: `${YEAR}-01-01`, to: `${YEAR}-03-31`, payDate: `${YEAR}-04-25`, targets: [{ employeeId: emp.c, amount: '2500000' }] }).expect(201)).body as RunDetailDto;
    expect(r.no).toMatch(new RegExp(`^BNS-${YEAR}-04-25`));
    const d = (await hrd.agent.get(`/api/v1/payroll/runs/${r.id}`).expect(200)).body as RunDetailDto;
    expect(line(d, emp.c)!.lines!.find((x) => x.code === 'BONUS')?.amount).toBe('2500000.00');
    const row = await prisma.payRun.findUniqueOrThrow({ where: { id: r.id } });
    expect(JSON.stringify(row.meta)).not.toContain('2500000');
  });

  it('bonus dimasukkan ke siklus bulanan draf sebagai penyesuaian kena pajak', async () => {
    const month = `${YEAR}-03`;
    await prisma.hrPeriod.upsert({ where: { companyId_month: { companyId, month } }, create: { companyId, month, closedAt: new Date() }, update: { closedAt: new Date() } });
    const run = (await post(staff, '/api/v1/payroll/runs', { kind: 'BULANAN', month }).expect(201)).body as RunDetailDto;
    const after = (await post(hrd, '/api/v1/payroll/bonus/to-monthly', { runId: run.id, ruleId: multiple, from: `${YEAR}-01-01`, to: `${YEAR}-03-31` }).expect(201)).body as RunDetailDto;
    expect(line(after, emp.a)!.lines!.find((x) => x.code === 'BONUS')?.amount).toBe('9000000.00');
  });
});
