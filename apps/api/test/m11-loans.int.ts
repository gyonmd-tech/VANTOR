/** M11 v0.12.2: kasbon & pinjaman — request, supervisor → HR → Finance, disbursement, deferral, payroll instalments, prepayment. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { hash } from '@node-rs/argon2';
import { uuidv7 } from '@vantor/domain-kit';
import type { GradeDto, HrRequestDto, LoanDto, MyLoansDto, RunDetailDto } from '@vantor/contracts';
import { ADMIN_PASSWORD, createTestApp, loginAs } from './helpers.js';
import type { PrismaService } from '../src/platform/prisma/prisma.service.js';
import { OutboxService } from '../src/platform/outbox/outbox.service.js';
import { HrCrypto } from '../src/modules/hr/sensitive.js';
import { PayrollSetupService } from '../src/modules/payroll/setup.js';
import { AssistantToolRegistry } from '../src/platform/assistant/tool-registry.js';
import type { Actor } from '../src/platform/auth/actor.js';
import { P } from '@vantor/contracts';

let app: NestExpressApplication;
let prisma: PrismaService;
let companyId = '';
let branchId = '';
const RUN = `LN${Date.now().toString(36).toUpperCase().slice(-5)}`;
const PW = 'Test-Loan-Password-1';
const user = (k: string) => `${k}.${RUN.toLowerCase()}`;
// An old year nobody else uses (the payroll test uses 1880–1939).
const YEAR = 1940 + (Date.now() % 50);
const emp = { lead: '', borrower: '' };
type S = Awaited<ReturnType<typeof loginAs>>;
let admin: S;
let lead: S;
let me: S;
let hrd: S;
let staff: S;
let fin: S;
let loanId = '';
let cashAccountId = '';

const post = (s: S, url: string, body: object = {}) => s.agent.post(url).set('x-csrf-token', s.csrf).send(body);
const flush = async () => {
  while ((await app.get(OutboxService).processBatch()) > 0) {
    /* drain */
  }
};
async function login(key: string, roleCode: string): Promise<S> {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const id = uuidv7();
  await prisma.user.create({ data: { id, companyId, username: user(key), fullName: `Uji ${key}`, passwordHash: await hash(PW), roles: { create: [{ roleId: role.id }] }, branches: { create: [{ branchId }] } } });
  if (key === 'lead' || key === 'borrower') await prisma.hrEmployee.update({ where: { id: emp[key] }, data: { userId: id } });
  return loginAs(app, user(key), PW);
}
const loan = async () => ((await me.agent.get('/api/v1/absensi/loans').expect(200)).body as MyLoansDto).loans.find((l) => l.id === loanId)!;
async function decideHr(requestId: string) {
  await post(lead, `/api/v1/absensi/requests/${requestId}/decide`, { decision: 'SETUJU' }).expect(200);
  await post(hrd, `/api/v1/absensi/requests/${requestId}/decide`, { decision: 'SETUJU' }).expect(200);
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
  const depId = uuidv7();
  await prisma.hrDepartment.create({ data: { id: depId, companyId, code: RUN, name: `Gudang ${RUN}` } });
  const posId = uuidv7();
  await prisma.hrPosition.create({ data: { id: posId, companyId, departmentId: depId, name: 'Staf gudang', level: 'Staf' } });
  for (const key of ['lead', 'borrower'] as const) {
    const id = uuidv7();
    await prisma.hrEmployee.create({ data: { id, companyId, code: `${RUN}-${key}`, name: `Uji ${key} ${RUN}`, gender: 'L', birthDate: new Date('1900-01-01'), phone: '0811', branchId, departmentId: depId, positionId: posId, employmentType: 'PKWTT', joinDate: new Date(`${YEAR - 3}-01-01T00:00:00Z`), supervisorId: key === 'lead' ? null : emp.lead, methods: ['HP'] } });
    emp[key] = id;
  }
  const c = app.get(HrCrypto);
  const nik = `3275${String(Date.now()).slice(-12)}`;
  await prisma.hrEmployeeSensitive.create({ data: { employeeId: emp.borrower, companyId, nikEnc: c.seal(nik), nikHash: c.nikHash(nik), bankName: 'BCA', bankAccountEnc: c.seal('5550001112'), addressEnc: c.seal('Jl. Uji'), ptkp: 'TK/0' } });
  admin = await loginAs(app, 'admin', ADMIN_PASSWORD);
  lead = await login('lead', 'ATASAN');
  me = await login('borrower', 'KARYAWAN');
  hrd = await login('hrd', 'MANAJER_HRD');
  staff = await login('staff', 'STAF_HRD');
  fin = await login('fin', 'FINANCE_MANAGER');
  cashAccountId = (await prisma.cashAccount.findFirstOrThrow({ where: { companyId, kind: 'BANK', isActive: true } })).id;
  // Basic pay 4.000.000, no BPJS, from long ago.
  const g = (await post(admin, '/api/v1/payroll/grades', { code: RUN.slice(-6), name: `Gol ${RUN}`, frequency: 'MONTHLY', taxMethod: 'GROSS', components: [{ code: 'POKOK', label: 'Gaji pokok', kind: 'FIXED', amount: '4000000.00' }] }).expect(201)).body as GradeDto;
  const nobpjs = { kesehatan: false, jht: false, jkk: false, jkm: false, jp: false, risk: 'SANGAT_RENDAH' };
  await post(admin, '/api/v1/payroll/profiles', { employeeId: emp.borrower, effectiveFrom: `${YEAR - 3}-01-01`, gradeId: g.id, frequency: 'MONTHLY', taxMethod: 'GROSS', basic: '4000000.00', dailyWage: null, overrides: {}, bpjs: nobpjs, reason: 'Uji' }).expect(201);
  const s = (await admin.agent.get('/api/v1/payroll/settings').expect(200)).body as object;
  await admin.agent.put('/api/v1/payroll/settings').set('x-csrf-token', admin.csrf).send({ ...s, netFloorPct: 60, fullDaysWhenUnscheduled: false }).expect(200);
});
afterAll(async () => {
  await app?.close();
});

describe('Kasbon & pinjaman (v0.12.2)', () => {
  it('pengajuan dari HP dicek plafon masa kerja; di atas batas ditolak', async () => {
    const m = (await me.agent.get('/api/v1/absensi/loans').expect(200)).body as MyLoansDto;
    expect(m.limits).toMatchObject({ kasbonMax: '2000000.00', loanMax: '16000000.00', maxTenor: 12 });
    await post(me, '/api/v1/absensi/loans', { kind: 'PINJAMAN', amount: '16000001', tenor: 4, reason: 'Renovasi rumah' }).expect(422);
    const l = (await post(me, '/api/v1/absensi/loans', { kind: 'PINJAMAN', amount: '8000000', tenor: 4, reason: 'Renovasi rumah' }).expect(201)).body as LoanDto;
    loanId = l.id;
    expect(l).toMatchObject({ status: 'DIAJUKAN', amount: '8000000.00', tenor: 4 });
    await post(me, '/api/v1/absensi/loans', { kind: 'PINJAMAN', amount: '1000000', tenor: 2, reason: 'Lagi' }).expect(422); // one at a time
    const row = await prisma.payLoan.findUniqueOrThrow({ where: { id: loanId } });
    expect(row.amountEnc).not.toContain('8000000');
  });

  it('atasan → HR → Keuangan; pengaju tidak bisa memutuskan sendiri', async () => {
    const row = await prisma.payLoan.findUniqueOrThrow({ where: { id: loanId } });
    const q = (await lead.agent.get('/api/v1/absensi/approvals').expect(200)).body as HrRequestDto[];
    expect(q.find((x) => x.id === row.requestId)?.loan).toMatchObject({ loanId, kind: 'PINJAMAN', amount: '8000000.00' });
    await post(me, `/api/v1/absensi/requests/${row.requestId}/decide`, { decision: 'SETUJU' }).expect(403);
    await decideHr(row.requestId!);
    expect((await loan()).status).toBe('MENUNGGU_KEUANGAN');
    const req = await prisma.approvalRequest.findFirstOrThrow({ where: { docType: 'LOAN', docId: loanId, status: 'PENDING' } });
    await post(fin, `/api/v1/approvals/${req.id}/decide`, { decision: 'APPROVE' }).expect(200);
    await flush();
    expect((await loan()).status).toBe('DISETUJUI');
  });

  it('dicairkan lewat file bank: gagal → ulang → cair; jadwal 4 × 2 jt; jurnal piutang karyawan', async () => {
    const d1 = (await post(fin, '/api/v1/payroll/loans/disbursements', { loanIds: [loanId], date: `${YEAR}-01-15`, cashAccountId, method: 'TRANSFER' }).expect(201)).body as { id: string };
    const f = await fin.agent.get(`/api/v1/payroll/loans/disbursements/${d1.id}/file?format=BCA`).expect(200);
    expect(f.text).toContain('5550001112');
    expect(f.text).toContain('8000000');
    await post(fin, `/api/v1/payroll/loans/disbursements/${d1.id}/mark`, { loanIds: [loanId], status: 'GAGAL', reason: 'Rekening salah' }).expect(204);
    expect((await loan()).status).toBe('DISETUJUI');
    const d2 = (await post(fin, '/api/v1/payroll/loans/disbursements', { loanIds: [loanId], date: `${YEAR}-01-15`, cashAccountId, method: 'TRANSFER' }).expect(201)).body as { id: string };
    await post(fin, `/api/v1/payroll/loans/disbursements/${d2.id}/mark`, { loanIds: [loanId], status: 'CAIR' }).expect(204);
    await flush();
    const l = await loan();
    expect(l.status).toBe('BERJALAN');
    expect(l.installments.map((i) => [i.dueMonth, i.amount])).toEqual([1, 2, 3, 4].map((k) => [`${YEAR}-${String(k + 1).padStart(2, '0')}`, '2000000.00']));
    const j = await prisma.journalEntry.findFirstOrThrow({ where: { sourceId: d2.id, sourceType: 'LOAN_DISBURSEMENT' }, include: { lines: true } });
    const rec = await prisma.accountMapping.findFirstOrThrow({ where: { companyId, key: 'EMPLOYEE_RECEIVABLE' } });
    expect(j.lines.filter((x) => x.accountId === rec.accountId).reduce((a, x) => a + Number(x.debit), 0)).toBe(8_000_000);
  });

  it('tunda cicilan 1 bulan lewat atasan → HR', async () => {
    await post(me, `/api/v1/absensi/loans/${loanId}/defer`, { months: 3, reason: 'Anak sakit' }).expect(422); // max 2
    await post(me, `/api/v1/absensi/loans/${loanId}/defer`, { months: 1, reason: 'Anak sakit' }).expect(204);
    const r = await prisma.hrRequest.findFirstOrThrow({ where: { employeeId: emp.borrower, kind: 'TUNDA', status: 'MENUNGGU' } });
    await decideHr(r.id);
    expect((await loan()).installments[0]!.dueMonth).toBe(`${YEAR}-03`);
  });

  it('siklus memotong cicilan sampai batas gaji bersih; sisanya pindah ke bulan berikutnya saat siklus disetujui', async () => {
    const month = `${YEAR}-03`;
    await prisma.hrPeriod.upsert({ where: { companyId_month: { companyId, month } }, create: { companyId, month, closedAt: new Date() }, update: { closedAt: new Date() } });
    const created = (await post(staff, '/api/v1/payroll/runs', { kind: 'BULANAN', month }).expect(201)).body as RunDetailDto;
    const r = (await hrd.agent.get(`/api/v1/payroll/runs/${created.id}`).expect(200)).body as RunDetailDto; // staff sees no amounts
    const line = r.lines.find((l) => l.employeeId === emp.borrower)!;
    // Gross 4 jt, floor 60% = 2,4 jt → only 1,6 jt of the 2 jt instalment fits.
    expect(line.lines!.find((x) => x.code.startsWith('CICIL:'))?.amount).toBe('1600000.00');
    expect(line.amounts!.net).toBe('2400000.00');
    expect(line.checks).toContain('CICILAN_DITUNDA');
    for (const l of r.lines.filter((x) => x.checks.length)) await post(staff, `/api/v1/payroll/runs/${r.id}/lines/${l.employeeId}/check`, { checked: true }).expect(204);
    await post(staff, `/api/v1/payroll/runs/${r.id}/submit`).expect(201);
    for (const who of [hrd, fin]) {
      const req = await prisma.approvalRequest.findFirstOrThrow({ where: { docType: 'PAYROLL', docId: r.id, status: 'PENDING' } });
      await post(who, `/api/v1/approvals/${req.id}/decide`, { decision: 'APPROVE' }).expect(200);
      await flush();
    }
    const l = await loan();
    expect(l.installments[0]).toMatchObject({ status: 'TERPOTONG', amount: '1600000.00', runNo: `GJ-${month}` });
    expect(l.installments.at(-1)).toMatchObject({ seq: 5, dueMonth: `${YEAR}-04`, amount: '400000.00', status: 'JADWAL' });
    expect(l.outstanding).toBe('6400000.00');
  });

  it('pelunasan cepat memotong dari cicilan terakhir; lunas penuh menutup pinjaman', async () => {
    await post(fin, `/api/v1/payroll/loans/${loanId}/prepay`, { amount: '9000000', date: `${YEAR}-03-20`, cashAccountId }).expect(422);
    await post(fin, `/api/v1/payroll/loans/${loanId}/prepay`, { amount: '2400000', date: `${YEAR}-03-20`, cashAccountId }).expect(204);
    let l = await loan();
    expect(l.outstanding).toBe('4000000.00');
    expect(l.installments.filter((i) => i.status === 'LUNAS_CEPAT').map((i) => i.seq)).toEqual([4, 5]);
    await post(fin, `/api/v1/payroll/loans/${loanId}/prepay`, { amount: '4000000', date: `${YEAR}-03-21`, cashAccountId }).expect(204);
    await flush();
    l = await loan();
    expect(l.status).toBe('LUNAS');
    const repaid = await prisma.journalEntry.findMany({ where: { sourceType: 'LOAN_REPAYMENT', lines: { some: { companyId } } }, include: { lines: true }, orderBy: { createdAt: 'desc' }, take: 2 });
    expect(repaid.length).toBe(2);
  });

  it('Asisten AI: pinjaman saya (milik sendiri) dan ringkasan HR tanpa nama', async () => {
    const reg = app.get(AssistantToolRegistry);
    const tools = new Map(reg.forActor(new Set([P.attendance.self, P.payroll.view])).map((t) => [t.name, t]));
    const actor = (userId: string, perms: string[]): Actor => ({ userId, companyId, username: 'x', fullName: 'X', roles: [], roleIds: [], permissions: new Set(perms), branchIds: [branchId], sessionId: 's', requestId: 'r', ip: null });
    const u = await prisma.user.findUniqueOrThrow({ where: { username: user('borrower') } });
    const mine = await tools.get('sisa_pinjaman_saya')!.run(actor(u.id, [P.attendance.self]), {});
    expect(mine.data).toMatchObject({ batas_baru: { pinjaman_maks: 16_000_000 } });
    const hr = await tools.get('pinjaman_karyawan')!.run(actor(uuidv7(), [P.payroll.view, P.payroll.amounts]), {});
    const names = (await prisma.hrEmployee.findMany({ where: { companyId }, select: { name: true } })).map((e) => e.name);
    expect(names.some((n) => JSON.stringify(hr.data).includes(n))).toBe(false);
    expect(reg.forActor(new Set([P.attendance.self])).map((t) => t.name)).not.toContain('pinjaman_karyawan');
  });

  it('karyawan biasa tidak melihat daftar pinjaman semua orang', async () => {
    await me.agent.get('/api/v1/payroll/loans').expect(403);
    const all = (await staff.agent.get('/api/v1/payroll/loans').expect(200)).body as LoanDto[];
    expect(all.find((x) => x.id === loanId)?.amount).toBeNull(); // Staf HRD: masked
  });
});
