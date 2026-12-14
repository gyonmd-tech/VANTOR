/** M11 v0.12.4: withholder identity, completeness check, December guard (TX-R04), prior employer, 1721-A1 issue/revision, Coretax files, reports. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { hash } from '@node-rs/argon2';
import { uuidv7 } from '@vantor/domain-kit';
import { pph21Annual } from '@vantor/payroll-core';
import type {
  A1DetailDto,
  A1ListDto,
  CompareReportDto,
  CostReportDto,
  GradeDto,
  MySlipsDto,
  PayPaymentDto,
  Pph21MonthDto,
  RunDetailDto,
  TaxIssuesDto,
  TaxSettingsDto,
  TrendReportDto,
} from '@vantor/contracts';
import { createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import { OutboxService } from '../src/platform/outbox/outbox.service.js';
import { PayrollSetupService } from '../src/modules/payroll/setup.js';
import { HrCrypto } from '../src/modules/hr/sensitive.js';

let app: NestExpressApplication;
let prisma: PrismaService;
let companyId = '';
let branchId = '';
let taxBranch = ''; // own branch: the shared test company has many other employees with incomplete data
let cashAccountId = '';
const RUN = `TX${Date.now().toString(36).toUpperCase().slice(-5)}`;
const PW = 'Test-Tax-Password-1';
const user = (k: string) => `${k}.${RUN.toLowerCase()}`;
// A future year nobody else uses (other payroll tests: 1800–1989); the tax API accepts 2020–2100.
const YEAR = 2040 + (Date.now() % 50);
const emp = { a: '', b: '', c: '' };
type S = Awaited<ReturnType<typeof loginAs>>;
let hrd: S;
let staff: S;
let fin: S;
const post = (s: S, url: string, body: object = {}) =>
  s.agent.post(url).set('x-csrf-token', s.csrf).send(body);
const put = (s: S, url: string, body: object = {}) =>
  s.agent.put(url).set('x-csrf-token', s.csrf).send(body);
const flush = async () => {
  while ((await app.get(OutboxService).processBatch()) > 0) {
    /* drain */
  }
};
async function login(key: string, roleCode: string): Promise<S> {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  await prisma.user.create({
    data: {
      id: uuidv7(),
      companyId,
      username: user(key),
      fullName: `Uji ${key}`,
      passwordHash: await hash(PW),
      roles: { create: [{ roleId: role.id }] },
      branches: { create: [{ branchId }] },
    },
  });
  return loginAs(app, user(key), PW);
}
const line = (r: RunDetailDto, id: string) => r.lines.find((l) => l.employeeId === id);
const nik = (k: string) =>
  `3171${String(Date.now()).slice(-8)}${'abc'.indexOf(k)}${'0'.repeat(3)}`.slice(0, 16);

async function monthly(month: string): Promise<string> {
  await prisma.hrPeriod.upsert({
    where: { companyId_month: { companyId, month } },
    create: { companyId, month, closedAt: new Date() },
    update: { closedAt: new Date() },
  });
  return (
    (await post(staff, '/api/v1/payroll/runs', { kind: 'BULANAN', month }).expect(201))
      .body as RunDetailDto
  ).id;
}
async function approve(runId: string): Promise<void> {
  const r = (await staff.agent.get(`/api/v1/payroll/runs/${runId}`).expect(200))
    .body as RunDetailDto;
  for (const l of r.lines.filter((x) => x.checks.length))
    await post(staff, `/api/v1/payroll/runs/${runId}/lines/${l.employeeId}/check`, {
      checked: true,
    }).expect(204);
  await post(staff, `/api/v1/payroll/runs/${runId}/submit`).expect(201);
  for (const who of [hrd, fin]) {
    const req = await prisma.approvalRequest.findFirstOrThrow({
      where: { docType: 'PAYROLL', docId: runId, status: 'PENDING' },
    });
    await post(who, `/api/v1/approvals/${req.id}/decide`, { decision: 'APPROVE' }).expect(200);
    await flush();
  }
}
async function pay(runId: string, date: string): Promise<void> {
  const p = (
    await post(fin, `/api/v1/payroll/runs/${runId}/payments`, {
      employeeIds: [],
      date,
      cashAccountId,
      method: 'TUNAI',
    }).expect(201)
  ).body as PayPaymentDto[];
  const s = p.at(-1)!;
  await post(fin, `/api/v1/payroll/payments/${s.id}/mark`, {
    employeeIds: s.items.map((i) => i.employeeId),
    status: 'DIBAYAR',
  }).expect(201);
  await flush();
}

beforeAll(async () => {
  const t = await createTestApp();
  app = t.app;
  prisma = t.prisma;
  companyId = t.seeded.companyId;
  await prisma.companyModule.deleteMany({ where: { companyId } });
  await app.get(PayrollSetupService).setupCompany(companyId);
  branchId = (await prisma.branch.findFirstOrThrow({ where: { companyId } })).id;
  cashAccountId = (
    await prisma.cashAccount.findFirstOrThrow({
      where: { companyId, kind: 'BANK', isActive: true },
    })
  ).id;
  taxBranch = uuidv7();
  await prisma.branch.create({
    data: { id: taxBranch, companyId, code: RUN, name: `Cabang ${RUN}`, kind: 'OFFICE' },
  });
  const depId = uuidv7();
  await prisma.hrDepartment.create({
    data: { id: depId, companyId, code: RUN, name: `Pajak ${RUN}` },
  });
  const posId = uuidv7();
  await prisma.hrPosition.create({
    data: { id: posId, companyId, departmentId: depId, name: 'Staf pajak', level: 'Staf' },
  });
  const c = app.get(HrCrypto);
  // a: whole year (Kristen, gets THR Natal) · b: joined in July from another employer · c: leaves in November.
  const people: [keyof typeof emp, string, string | null, string, string | null][] = [
    ['a', `${YEAR - 3}-01-01`, null, 'TK/0', 'KRISTEN'],
    ['b', `${YEAR}-07-01`, null, 'K/1', 'ISLAM'],
    ['c', `${YEAR - 3}-01-01`, `${YEAR}-11-20`, 'TK/0', 'ISLAM'],
  ];
  for (const [k, join, left, ptkp, religion] of people) {
    const id = uuidv7();
    await prisma.hrEmployee.create({
      data: {
        id,
        companyId,
        code: `${RUN}-${k}`,
        name: `Uji ${k} ${RUN}`,
        gender: 'L',
        birthDate: new Date('1990-01-01'),
        phone: '0811',
        branchId: taxBranch,
        departmentId: depId,
        positionId: posId,
        employmentType: 'PKWTT',
        religion,
        joinDate: new Date(`${join}T00:00:00Z`),
        leftOn: left ? new Date(`${left}T00:00:00Z`) : null,
        active: !left,
        methods: ['HP'],
      },
    });
    // c's NIK starts invalid (completeness check).
    const n = k === 'c' ? '12345' : nik(k);
    await prisma.hrEmployeeSensitive.create({
      data: {
        employeeId: id,
        companyId,
        nikEnc: c.seal(n),
        nikHash: c.nikHash(n),
        bankName: '',
        bankAccountEnc: c.seal(''),
        addressEnc: c.seal('Jl. Pajak 1'),
        ptkp,
      },
    });
    emp[k] = id;
  }
  await prisma.hrHoliday.upsert({
    where: { companyId_date: { companyId, date: new Date(`${YEAR}-12-25T00:00:00Z`) } },
    create: {
      companyId,
      date: new Date(`${YEAR}-12-25T00:00:00Z`),
      name: `Natal ${RUN}`,
      kind: 'NASIONAL',
    },
    update: { name: `Natal ${RUN}` },
  });
  hrd = await login('hrd', 'MANAJER_HRD');
  staff = await login('staff', 'STAF_HRD');
  fin = await login('fin', 'FINANCE_MANAGER');
  const g = (
    await post(hrd, '/api/v1/payroll/grades', {
      code: RUN.slice(-6),
      name: `Gol ${RUN}`,
      frequency: 'MONTHLY',
      taxMethod: 'GROSS',
      components: [{ code: 'POKOK', label: 'Gaji pokok', kind: 'FIXED', amount: '10000000.00' }],
    }).expect(201)
  ).body as GradeDto;
  const nobpjs = {
    kesehatan: false,
    jht: false,
    jkk: false,
    jkm: false,
    jp: false,
    risk: 'SANGAT_RENDAH',
  };
  for (const k of ['a', 'b', 'c'] as const)
    await post(hrd, '/api/v1/payroll/profiles', {
      employeeId: emp[k],
      effectiveFrom: k === 'b' ? `${YEAR}-07-01` : `${YEAR - 3}-01-01`,
      gradeId: g.id,
      frequency: 'MONTHLY',
      taxMethod: 'GROSS',
      basic: '10000000.00',
      dailyWage: null,
      overrides: {},
      bpjs: nobpjs,
      reason: 'Uji',
    }).expect(201);
});
afterAll(async () => {
  await prisma?.hrHoliday.deleteMany({ where: { companyId, name: `Natal ${RUN}` } });
  await app?.close();
});

describe('Pemotong pajak & kelengkapan (R1, R2)', () => {
  it('hanya pengatur yang mengubah; nomor tidak boleh mundur', async () => {
    const s = (await hrd.agent.get('/api/v1/payroll/tax/settings').expect(200))
      .body as TaxSettingsDto;
    const branches = s.branches.map((b) => ({
      branchId: b.branchId,
      nitku: b.branchId === taxBranch ? '0123456789012345000001' : b.nitku,
    }));
    const body = {
      npwp: '0123456789012345',
      signer: { name: 'Rini Pajak', id: '3171010101010001', title: 'Manajer HRD' },
      branches,
      numbering: { year: YEAR, prefix: `1.1-12.${String(YEAR).slice(-2)}-`, lastSeq: 0 },
    };
    await put(staff, '/api/v1/payroll/tax/settings', body).expect(403);
    await put(hrd, '/api/v1/payroll/tax/settings', { ...body, npwp: '123' }).expect(400);
    const saved = (await put(hrd, '/api/v1/payroll/tax/settings', body).expect(200))
      .body as TaxSettingsDto;
    expect(saved.signer?.name).toBe('Rini Pajak');
    const row = await prisma.payTaxSetting.findUniqueOrThrow({ where: { companyId } });
    expect(row.signerEnc).not.toContain('3171010101010001'); // sealed (TX-R05)
    await put(hrd, '/api/v1/payroll/tax/settings', {
      ...body,
      numbering: { year: YEAR, prefix: body.numbering.prefix, lastSeq: 5 },
    }).expect(200);
    await put(hrd, '/api/v1/payroll/tax/settings', body).expect(409); // 5 → 0 goes backwards
    await prisma.payTaxNumbering.update({
      where: { companyId_year: { companyId, year: YEAR } },
      data: { lastSeq: 0 },
    });
  });

  it('pemberi kerja sebelumnya: tersegel, staf tanpa nominal tidak boleh mengisi', async () => {
    const body = {
      employeeId: emp.b,
      year: YEAR,
      employer: 'PT Lama',
      npwp: null,
      fromMonth: 1,
      toMonth: 6,
      neto: '40000000.00',
      withheld: '1000000.00',
      slipNo: null,
    };
    await post(staff, '/api/v1/payroll/tax/prior', body).expect(403);
    await post(hrd, '/api/v1/payroll/tax/prior', { ...body, toMonth: 7 }).expect(409); // overlaps the join month
    const list = (await post(hrd, '/api/v1/payroll/tax/prior', body).expect(201)).body;
    expect(list).toEqual([expect.objectContaining({ employer: 'PT Lama', neto: '40000000.00' })]);
    const masked = (
      await staff.agent
        .get(`/api/v1/payroll/tax/prior?employeeId=${emp.b}&year=${YEAR}`)
        .expect(200)
    ).body;
    expect(masked[0].neto).toBeNull();
  });
});

describe('Hitungan setahun & 1721-A1 (R4, R5)', () => {
  let nov = '';
  let dec = '';
  let thr = '';
  it('November: c keluar → hitungan setahun; dibayar → 1721-A1 c tertunda karena NIK belum benar', async () => {
    nov = await monthly(`${YEAR}-11`);
    await approve(nov);
    const issues = (
      await hrd.agent
        .get(`/api/v1/payroll/tax/issues?year=${YEAR}&month=${YEAR}-11&branchId=${taxBranch}`)
        .expect(200)
    ).body as TaxIssuesDto;
    expect(issues.ready).toBe(false);
    expect(issues.issues).toEqual([expect.objectContaining({ code: 'NIK', employeeId: emp.c })]);
    await hrd.agent
      .get(`/api/v1/payroll/tax/pph21/bpmp.xlsx?month=${YEAR}-11&branchId=${taxBranch}`)
      .expect(422); // TX-R03
    await pay(nov, `${YEAR}-11-28`);
    const l = (await hrd.agent.get(`/api/v1/payroll/tax/a1?year=${YEAR}`).expect(200))
      .body as A1ListDto;
    expect(l.slips.some((x) => x.employeeId === emp.c)).toBe(false);
    expect(l.pending).toContainEqual(
      expect.objectContaining({ employeeId: emp.c, reason: expect.stringContaining('NIK') }),
    );
  });

  it('NIK dibetulkan → terbitkan: nomor urut 1, lebih/kurang 0 karena sudah dihitung setahun', async () => {
    const c = app.get(HrCrypto);
    const n = nik('c');
    await prisma.hrEmployeeSensitive.update({
      where: { employeeId: emp.c },
      data: { nikEnc: c.seal(n), nikHash: c.nikHash(n) },
    });
    await post(staff, '/api/v1/payroll/tax/a1/issue', { year: YEAR }).expect(403); // needs amounts
    expect(
      (await post(hrd, '/api/v1/payroll/tax/a1/issue', { year: YEAR }).expect(200)).body,
    ).toMatchObject({ issued: 1 });
    const l = (await hrd.agent.get(`/api/v1/payroll/tax/a1?year=${YEAR}`).expect(200))
      .body as A1ListDto;
    const s = l.slips.find((x) => x.employeeId === emp.c)!;
    expect(s).toMatchObject({
      no: `1.1-12.${String(YEAR).slice(-2)}-0000001`,
      revision: 0,
      months: { from: 1, to: 11 },
    });
    expect(
      (
        (
          await hrd.agent
            .get(`/api/v1/payroll/tax/issues?year=${YEAR}&month=${YEAR}-11&branchId=${taxBranch}`)
            .expect(200)
        ).body as TaxIssuesDto
      ).ready,
    ).toBe(true);
    expect(Number(s.form!.f1)).toBeLessThan(10_000_000); // only November is in this test's year, prorata to the 20th
    expect(s.form!.f22).toBe('0.00');
    const masked = (await staff.agent.get(`/api/v1/payroll/tax/a1?year=${YEAR}`).expect(200))
      .body as A1ListDto;
    expect(masked.slips.find((x) => x.employeeId === emp.c)!.form).toBeNull();
  });

  it('Desember dihitung, lalu THR Natal disetujui → Desember perlu dihitung ulang (TX-R04)', async () => {
    dec = await monthly(`${YEAR}-12`);
    let d = (await hrd.agent.get(`/api/v1/payroll/runs/${dec}`).expect(200)).body as RunDetailDto;
    expect(d.needsRecalc).toBeNull();
    thr = (
      (
        await post(staff, '/api/v1/payroll/runs', {
          kind: 'THR',
          holidayDate: `${YEAR}-12-25`,
          payDate: `${YEAR}-12-18`,
        }).expect(201)
      ).body as RunDetailDto
    ).id;
    await approve(thr);
    d = (await hrd.agent.get(`/api/v1/payroll/runs/${dec}`).expect(200)).body as RunDetailDto;
    expect(d.needsRecalc).toContain('THR');
    await post(staff, `/api/v1/payroll/runs/${dec}/submit`).expect(409);
    d = (await post(staff, `/api/v1/payroll/runs/${dec}/recalculate`).expect(201))
      .body as RunDetailDto;
    expect(d.needsRecalc).toBeNull();
    // a: Nov 10 jt + THR 10 jt + Dec 10 jt; PPh Desember = setahun − (Nov + THR).
    const t = (await hrd.agent.get(`/api/v1/payroll/runs/${thr}`).expect(200)).body as RunDetailDto;
    const n = (await hrd.agent.get(`/api/v1/payroll/runs/${nov}`).expect(200)).body as RunDetailDto;
    const withheld =
      Number(line(t, emp.a)!.amounts!.pph21) + Number(line(n, emp.a)!.amounts!.pph21);
    const want = pph21Annual({
      grossYear: 30_000_000,
      pensionContribYear: 0,
      months: 12,
      ptkp: 'TK/0',
      withheld,
    });
    const hr = (await hrd.agent.get(`/api/v1/payroll/runs/${dec}`).expect(200))
      .body as RunDetailDto;
    expect(line(hr, emp.a)!.amounts!.pph21).toBe(want.due.toString());
    // b: earlier employer's neto 40 jt & PPh 1 jt counted.
    const wantB = pph21Annual({
      grossYear: 20_000_000,
      pensionContribYear: 0,
      months: 6,
      ptkp: 'K/1',
      withheld: line(n, emp.b)!.amounts!.pph21,
      priorNeto: 40_000_000,
      priorWithheld: 1_000_000,
    });
    expect(line(hr, emp.b)!.amounts!.pph21).toBe(wantB.due.toString());
  });

  it('Desember dibayar → 1721-A1 a & b terbit otomatis; b mencatat pemberi kerja sebelumnya', async () => {
    await approve(dec);
    await pay(thr, `${YEAR}-12-18`);
    await pay(dec, `${YEAR}-12-28`);
    const l = (await hrd.agent.get(`/api/v1/payroll/tax/a1?year=${YEAR}`).expect(200))
      .body as A1ListDto;
    const a = l.slips.find((x) => x.employeeId === emp.a)!;
    const b = l.slips.find((x) => x.employeeId === emp.b)!;
    expect(a.form).toMatchObject({
      f1: '20000000.00',
      f7: '10000000.00',
      f8: '30000000.00',
      f22: '0.00',
    });
    expect(b.form).toMatchObject({ f14: '40000000.00', f19: '1000000.00', f22: '0.00' });
    expect(b.months).toEqual({ from: 7, to: 12 });
    expect(new Set([a.no, b.no, l.slips.find((x) => x.employeeId === emp.c)!.no]).size).toBe(3);
  });

  it('bonus Desember sesudahnya → 1721-A1 pembetulan dengan nomor yang sama (TX-R02)', async () => {
    const rule = (
      await post(hrd, '/api/v1/payroll/bonus-rules', {
        kind: 'TARGET',
        name: `Insentif ${RUN}`,
        config: { note: '' },
      }).expect(201)
    ).body as { id: string };
    const bonus = (
      (
        await post(staff, '/api/v1/payroll/runs', {
          kind: 'BONUS',
          ruleId: rule.id,
          from: `${YEAR}-12-01`,
          to: `${YEAR}-12-31`,
          payDate: `${YEAR}-12-30`,
          targets: [{ employeeId: emp.a, amount: '2000000' }],
        }).expect(201)
      ).body as RunDetailDto
    ).id;
    await approve(bonus);
    const before = (await hrd.agent.get(`/api/v1/payroll/tax/a1?year=${YEAR}`).expect(200))
      .body as A1ListDto;
    await pay(bonus, `${YEAR}-12-30`);
    const after = (await hrd.agent.get(`/api/v1/payroll/tax/a1?year=${YEAR}`).expect(200))
      .body as A1ListDto;
    const a0 = before.slips.find((x) => x.employeeId === emp.a)!;
    const a1 = after.slips.find((x) => x.employeeId === emp.a)!;
    expect(a1.no).toBe(a0.no);
    expect(a1.revision).toBe(1);
    expect(a1.form!.f7).toBe('12000000.00');
    expect(
      await prisma.payTaxSlip.count({ where: { companyId, employeeId: emp.a, year: YEAR } }),
    ).toBe(2);
    expect(after.slips.find((x) => x.employeeId === emp.b)!.revision).toBe(0); // unchanged → not re-issued
  });

  it('karyawan membuka 1721-A1 dengan PIN slip dan mengunduh PDF', async () => {
    const me = await login('karyawan', 'KARYAWAN');
    const u = await prisma.user.findUniqueOrThrow({ where: { username: user('karyawan') } });
    await prisma.hrEmployee.update({ where: { id: emp.a }, data: { userId: u.id } });
    const l = (await me.agent.get('/api/v1/absensi/slips').expect(200)).body as MySlipsDto;
    const t = l.taxSlips.find((x) => x.year === YEAR)!;
    expect(t).toMatchObject({ revision: 1, isNew: true });
    await put(me, '/api/v1/absensi/slips/pin', { pin: '482915' }).expect(204);
    await post(me, `/api/v1/absensi/slips/tax/${t.id}/open`, { pin: '000001' }).expect(422);
    const d = (
      await post(me, `/api/v1/absensi/slips/tax/${t.id}/open`, { pin: '482915' }).expect(200)
    ).body as A1DetailDto;
    expect(d.employee.nik).toHaveLength(16);
    expect(d.withholder.signer.name).toBe('Rini Pajak');
    const pdf = await post(me, `/api/v1/absensi/slips/tax/${t.id}/pdf`, { pin: '482915' }).expect(
      200,
    );
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(
      ((await me.agent.get('/api/v1/absensi/slips').expect(200)).body as MySlipsDto).taxSlips.find(
        (x) => x.year === YEAR,
      )!.isNew,
    ).toBe(false);
    // Someone else's slip is not reachable.
    const other = (await hrd.agent.get(`/api/v1/payroll/tax/a1?year=${YEAR}`).expect(200))
      .body as A1ListDto;
    await post(
      me,
      `/api/v1/absensi/slips/tax/${other.slips.find((x) => x.employeeId === emp.b)!.id}/open`,
      { pin: '482915' },
    ).expect(404);
  });
});

describe('Berkas Coretax & laporan (R3, R7)', () => {
  it('PPh 21 masa Desember: tarif setahun, total cocok; unduhan BPMP & BPA1 & ZIP', async () => {
    const m = (
      await hrd.agent
        .get(`/api/v1/payroll/tax/pph21?month=${YEAR}-12&branchId=${taxBranch}`)
        .expect(200)
    ).body as Pph21MonthDto;
    expect(m.rows.find((r) => r.employeeId === emp.a)).toMatchObject({
      annual: true,
      rate: 'Pasal 17 (setahun)',
    });
    expect(m.rows.length).toBe(2);
    const staffView = (
      await staff.agent
        .get(`/api/v1/payroll/tax/pph21?month=${YEAR}-12&branchId=${taxBranch}`)
        .expect(200)
    ).body as Pph21MonthDto;
    expect(staffView.totals.pph21).toBeNull();
    const x = await hrd.agent
      .get(`/api/v1/payroll/tax/pph21/bpmp.xlsx?month=${YEAR}-12&branchId=${taxBranch}`)
      .buffer(true)
      .expect(200);
    expect(x.headers['content-type']).toContain('spreadsheetml');
    await staff.agent
      .get(`/api/v1/payroll/tax/pph21/bpmp.xlsx?month=${YEAR}-12&branchId=${taxBranch}`)
      .expect(403);
    await hrd.agent.get(`/api/v1/payroll/tax/a1/bpa1.xlsx?year=${YEAR}`).expect(200);
    const z = await hrd.agent
      .get(`/api/v1/payroll/tax/a1/all.zip?year=${YEAR}`)
      .buffer(true)
      .expect(200);
    expect(z.headers['content-type']).toBe('application/zip');
    expect(
      await prisma.auditLog.count({
        where: {
          entity: 'payroll.tax_slip',
          action: 'EXPORT',
          actorId: (await prisma.user.findUniqueOrThrow({ where: { username: user('hrd') } })).id,
        },
      }),
    ).toBeGreaterThan(0);
  });

  it('biaya gaji per departemen, perbandingan & tren; staf HRD tanpa nominal', async () => {
    const c = (
      await hrd.agent
        .get(`/api/v1/payroll/reports/cost?from=${YEAR}-11&to=${YEAR}-12&group=department`)
        .expect(200)
    ).body as CostReportDto;
    const row = c.rows.find((r) => r.label === `Pajak ${RUN}`)!;
    expect(row.people).toBe(3);
    expect(Number(row.amounts!.bonusThr)).toBe(12_000_000);
    const sum = [
      'basic',
      'allowances',
      'overtime',
      'bonusThr',
      'bpjsEmployer',
      'taxAllowance',
    ].reduce((x, k) => x + Number(row.amounts![k as 'basic']), 0);
    expect(sum).toBeCloseTo(Number(row.amounts!.total), 2);
    const masked = (
      await staff.agent
        .get(`/api/v1/payroll/reports/cost?from=${YEAR}-11&to=${YEAR}-12&group=department`)
        .expect(200)
    ).body as CostReportDto;
    expect(masked.rows.every((r) => r.amounts === null)).toBe(true);
    const cmp = (
      await hrd.agent
        .get(`/api/v1/payroll/reports/compare?month=${YEAR}-12&against=prev&group=department`)
        .expect(200)
    ).body as CompareReportDto;
    expect(
      cmp.highlights.some((h) => h.component === 'bonusThr' && h.label === `Pajak ${RUN}`),
    ).toBe(true);
    const tr = (await hrd.agent.get(`/api/v1/payroll/reports/trend?to=${YEAR}-12`).expect(200))
      .body as TrendReportDto;
    expect(tr.points).toHaveLength(12);
    expect(tr.points.at(-1)!.people).toBeGreaterThanOrEqual(2);
  });
});
