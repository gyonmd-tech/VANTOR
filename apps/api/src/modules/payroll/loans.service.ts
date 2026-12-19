import { Injectable } from '@nestjs/common';
import { clock, DomainError, Money, uuidv7 } from '@vantor/domain-kit';
import { LOAN_DOC_TYPE, maskTail, P, type BankFormat, type LoanDeferInput, type LoanDisburseInput, type LoanDisburseMarkInput, type LoanDto, type LoanInstallmentDto, type LoanKind, type LoanPrepayInput, type LoanRequestInput, type LoanStatus, type MyLoansDto } from '@vantor/contracts';
import { checkLimit, firstDueMonth, schedule, tenureMonths, type LoanRules } from '@vantor/payroll-core';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { makeEvent } from '../../platform/outbox/domain-event.js';
import type { Actor } from '../../platform/auth/actor.js';
import { ApprovalFacade } from '../core/approvals/public/approval.facade.js';
import { AccountingFacade } from '../accounting/public/accounting.facade.js';
import { HrPayrollFacade } from '../hr/public/payroll.facade.js';
import type { PayrollRequestDecidedPayload } from '../hr/public/office.facade.js';
import { PayrollEvents, type PayrollLoanCashPayload } from './public/events.js';
import { PayrollCrypto } from './crypto.js';
import { PayrollSettingsService } from './settings.service.js';
import { ensureDefaultRules } from './setup.js';
import { bankFile, type BankFile } from './bank-files.js';

type Db = Tx | PrismaService;
type LoanRow = Prisma.PayLoanGetPayload<{ include: { installments: true } }>;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const today = () => ymd(new Date(clock.now().getTime() + 7 * 3_600_000));
const OPEN: LoanStatus[] = ['DIAJUKAN', 'MENUNGGU_KEUANGAN', 'DISETUJUI', 'CAIR_PROSES', 'BERJALAN'];
const addMonths = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};

/** A due instalment as the payroll run sees it. */
export type DueInstallment = { ref: string; loanId: string; seq: number; label: string; amount: string };

/**
 * Kasbon & pinjaman (v0.12.2, spec L1–L8): requests from the phone go supervisor → HR (HR requests) →
 * Finance (Approval inbox, docType LOAN); Finance disburses in cash or by bank file; payroll runs take
 * the instalments within the net floor; deferrals and early repayment; leaving staff settle in full.
 */
@Injectable()
export class PayrollLoansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly approvals: ApprovalFacade,
    private readonly accounting: AccountingFacade,
    private readonly crypto: PayrollCrypto,
    private readonly hr: HrPayrollFacade,
    private readonly settings: PayrollSettingsService,
  ) {}

  private assertOn(actor: Actor): void {
    if (actor.modulesOff?.includes('penggajian')) throw new DomainError('PAYROLL_MODULE_OFF_FORBIDDEN', 'Modul Penggajian sedang dimatikan.');
  }

  private amount(l: { amountEnc: string }): Money {
    return Money.of(this.crypto.open<string>(l.amountEnc));
  }

  private outstanding(l: LoanRow): Money {
    if (!['BERJALAN'].includes(l.status)) return ['LUNAS', 'DITOLAK', 'DIBATALKAN'].includes(l.status) ? Money.zero() : this.amount(l);
    return Money.sum(l.installments.filter((i) => i.status === 'JADWAL').map((i) => Money.of(this.crypto.open<string>(i.amountEnc))));
  }

  /** Basic pay used for limits: monthly basic, or daily wage × 25 for daily workers. */
  private async basicOf(companyId: string, employeeId: string): Promise<Money> {
    const p = (await this.settings.currentProfiles(this.prisma, companyId, today(), [employeeId])).get(employeeId);
    if (!p) return Money.zero();
    return p.frequency === 'WEEKLY' ? Money.of(p.amounts.dailyWage ?? 0).times(25) : Money.of(p.amounts.basic ?? 0);
  }

  private async usage(db: Db, employeeId: string, kind: LoanKind): Promise<{ usedThisYear: number; activeOfKind: number }> {
    const year = today().slice(0, 4);
    const rows = await db.payLoan.findMany({ where: { employeeId, kind }, select: { status: true, createdAt: true } });
    return {
      usedThisYear: rows.filter((r) => !['DITOLAK', 'DIBATALKAN'].includes(r.status) && ymd(r.createdAt).startsWith(year)).length,
      activeOfKind: rows.filter((r) => OPEN.includes(r.status as LoanStatus)).length,
    };
  }

  // ── Employee (Absensi) ──
  async mine(actor: Actor): Promise<MyLoansDto> {
    this.assertOn(actor);
    const me = await this.hr.self(actor);
    const rules = (await this.settings.settings(actor.companyId)).loans as LoanRules;
    const basic = await this.basicOf(actor.companyId, me.id);
    const tenure = tenureMonths(me.joinDate, today());
    const k = await this.usage(this.prisma, me.id, 'KASBON');
    const lim = (kind: LoanKind) => checkLimit({ kind, amount: 1, tenor: 1, basic: basic.toString(), tenure, usedThisYear: 0, activeOfKind: 0, rules }).max.toString();
    const rows = await this.prisma.payLoan.findMany({ where: { employeeId: me.id }, include: { installments: { orderBy: { seq: 'asc' } } }, orderBy: { createdAt: 'desc' }, take: 20 });
    return {
      loans: await this.dtos(this.prisma, actor, rows, true),
      limits: basic.isZero() ? null : { kasbonMax: lim('KASBON'), loanMax: lim('PINJAMAN'), maxTenor: rules.maxTenor, kasbonLeft: Math.max(0, rules.kasbonPerYear - k.usedThisYear), tenureMonths: tenure },
    };
  }

  async request(actor: Actor, input: LoanRequestInput): Promise<LoanDto> {
    this.assertOn(actor);
    const me = await this.hr.self(actor);
    const rules = (await this.settings.settings(actor.companyId)).loans as LoanRules;
    const basic = await this.basicOf(actor.companyId, me.id);
    const id = await this.prisma.tx(async (tx) => {
      const use = await this.usage(tx, me.id, input.kind);
      const c = checkLimit({ kind: input.kind, amount: input.amount, tenor: input.tenor, basic: basic.toString(), tenure: tenureMonths(me.joinDate, today()), ...use, rules });
      if (!c.ok) throw new DomainError('PAYROLL_LOAN_LIMIT', c.reason);
      const loanId = uuidv7();
      const amount = Money.of(input.amount).round().toString();
      await tx.payLoan.create({ data: { id: loanId, companyId: actor.companyId, employeeId: me.id, kind: input.kind, status: 'DIAJUKAN', amountEnc: this.crypto.seal(amount), tenor: input.kind === 'KASBON' ? 1 : input.tenor, reason: input.reason, createdBy: actor.userId } });
      const requestId = await this.hr.submitRequest(tx, actor, { employeeId: me.id, kind: 'PINJAMAN', payload: { loan: { loanId, kind: input.kind, amount, tenor: input.kind === 'KASBON' ? 1 : input.tenor } }, reason: input.reason });
      await tx.payLoan.update({ where: { id: loanId }, data: { requestId } });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'payroll.loan', entityId: loanId, after: { kind: input.kind, tenor: input.tenor } });
      return loanId;
    });
    return (await this.mine(actor)).loans.find((l) => l.id === id)!;
  }

  /** Ask to postpone instalments (supervisor → HR, Q5 C). */
  async requestDefer(actor: Actor, loanId: string, input: LoanDeferInput): Promise<void> {
    this.assertOn(actor);
    const me = await this.hr.self(actor);
    const rules = (await this.settings.settings(actor.companyId)).loans as LoanRules;
    await this.prisma.tx(async (tx) => {
      const loan = await tx.payLoan.findFirst({ where: { id: loanId, employeeId: me.id }, include: { installments: { orderBy: { seq: 'asc' } } } });
      if (!loan || loan.status !== 'BERJALAN') throw new DomainError('PAYROLL_LOAN_NOT_FOUND', 'Pinjaman berjalan tidak ditemukan.');
      if (input.months > rules.deferMaxMonths) throw new DomainError('PAYROLL_DEFER_LIMIT', `Tunda paling lama ${rules.deferMaxMonths} bulan.`);
      const year = today().slice(0, 4);
      const used = await tx.payLoanEvent.count({ where: { loanId: { in: (await tx.payLoan.findMany({ where: { employeeId: me.id }, select: { id: true } })).map((x) => x.id) }, kind: 'TUNDA', createdAt: { gte: new Date(`${year}-01-01T00:00:00Z`) } } });
      const pending = await tx.hrRequest.count({ where: { employeeId: me.id, kind: 'TUNDA', status: 'MENUNGGU' } });
      if (used + pending >= rules.deferPerYear) throw new DomainError('PAYROLL_DEFER_LIMIT', `Tunda cicilan sudah ${rules.deferPerYear}× tahun ini.`);
      const next = loan.installments.find((i) => i.status === 'JADWAL');
      if (!next) throw new DomainError('PAYROLL_DEFER_NOTHING', 'Tidak ada cicilan yang bisa ditunda.');
      await this.hr.submitRequest(tx, actor, { employeeId: me.id, kind: 'TUNDA', payload: { deferral: { loanId, months: input.months, fromMonth: next.dueMonth } }, reason: input.reason });
    });
  }

  // ── Decisions ──
  /** The supervisor/HR steps finished (hr.PayrollRequestDecided). Idempotent per loan status. */
  async onHrDecided(tx: Tx, actor: Actor, p: PayrollRequestDecidedPayload): Promise<void> {
    const loan = await tx.payLoan.findFirst({ where: { id: p.loanId, companyId: actor.companyId } });
    if (!loan) return;
    if (p.kind === 'TUNDA') {
      if (p.status !== 'DISETUJUI' || !p.months || !p.fromMonth) return;
      if (await tx.payLoanEvent.findFirst({ where: { loanId: loan.id, kind: 'TUNDA', note: `req:${p.requestId}` } })) return;
      const items = await tx.payLoanInstallment.findMany({ where: { loanId: loan.id, status: 'JADWAL', dueMonth: { gte: p.fromMonth } } });
      for (const i of items) await tx.payLoanInstallment.update({ where: { loanId_seq: { loanId: i.loanId, seq: i.seq } }, data: { dueMonth: addMonths(i.dueMonth, p.months) } });
      await tx.payLoanEvent.create({ data: { id: uuidv7(), loanId: loan.id, kind: 'TUNDA', months: p.months, note: `req:${p.requestId}`, createdBy: actor.userId } });
      return;
    }
    if (loan.status !== 'DIAJUKAN') return;
    if (p.status !== 'DISETUJUI') {
      await tx.payLoan.update({ where: { id: loan.id }, data: { status: p.status === 'DITOLAK' ? 'DITOLAK' : 'DIBATALKAN', closedAt: clock.now() } });
      return;
    }
    await ensureDefaultRules(tx, actor.companyId, LOAN_DOC_TYPE);
    await tx.payLoan.update({ where: { id: loan.id }, data: { status: 'MENUNGGU_KEUANGAN' } });
    const who = (await this.hr.employees(actor.companyId, today(), today(), tx)).find((e) => e.id === loan.employeeId);
    const amount = this.amount(loan);
    const r = await this.approvals.submit(tx, actor, {
      docType: LOAN_DOC_TYPE,
      docId: loan.id,
      docNo: `${loan.kind === 'KASBON' ? 'KSB' : 'PJM'}-${loan.id.slice(-6).toUpperCase()}`,
      amount: amount.toString(),
      branchId: null,
      summary: { title: `${loan.kind === 'KASBON' ? 'Kasbon' : 'Pinjaman'} ${who?.name ?? ''}`.trim(), lines: [{ label: 'Tenor', value: `${loan.tenor} bulan` }, { label: 'Keperluan', value: loan.reason }] },
    });
    if (r.status === 'AUTO_APPROVED') await this.onApproval(tx, actor, loan.id, true);
  }

  /** Finance decided in the Approval inbox (docType LOAN). Idempotent. */
  async onApproval(tx: Tx, actor: Actor, loanId: string, approved: boolean | null): Promise<void> {
    const status = approved === null ? 'DIBATALKAN' : approved ? 'DISETUJUI' : 'DITOLAK';
    const n = await tx.payLoan.updateMany({ where: { id: loanId, status: 'MENUNGGU_KEUANGAN' }, data: { status, ...(approved ? { approvedAt: clock.now() } : { closedAt: clock.now() }) } });
    if (n.count) await this.audit.record(tx, actor, { action: approved ? 'APPROVE' : 'REJECT', entity: 'payroll.loan', entityId: loanId });
  }

  // ── HR / Finance views ──
  async list(actor: Actor, status?: LoanStatus): Promise<LoanDto[]> {
    const rows = await this.prisma.payLoan.findMany({ where: { companyId: actor.companyId, ...(status ? { status } : {}) }, include: { installments: { orderBy: { seq: 'asc' } } }, orderBy: { createdAt: 'desc' }, take: 300 });
    return this.dtos(this.prisma, actor, rows, actor.permissions.has(P.payroll.amounts));
  }

  private async dtos(db: Db, actor: Actor, rows: LoanRow[], amounts: boolean): Promise<LoanDto[]> {
    if (!rows.length) return [];
    const people = new Map((await this.hr.employees(actor.companyId, '1900-01-01', today(), db)).map((e) => [e.id, e]));
    const items = await db.payLoanDisbursementItem.findMany({ where: { loanId: { in: rows.map((r) => r.id) } }, include: { disbursement: true } });
    const runs = new Map((await db.payRun.findMany({ where: { id: { in: rows.flatMap((r) => r.installments.map((i) => i.runId)).filter((x): x is string => !!x) } }, select: { id: true, no: true } })).map((r) => [r.id, r.no]));
    const year = today().slice(0, 4);
    const defers = await db.payLoanEvent.groupBy({ by: ['loanId'], where: { loanId: { in: rows.map((r) => r.id) }, kind: 'TUNDA', createdAt: { gte: new Date(`${year}-01-01T00:00:00Z`) } }, _count: true });
    return rows.map((l) => {
      const e = people.get(l.employeeId);
      const d = items.filter((i) => i.loanId === l.id).sort((a, b) => b.disbursement.createdAt.getTime() - a.disbursement.createdAt.getTime())[0];
      return {
        id: l.id,
        employeeId: l.employeeId,
        name: e?.name ?? '—',
        branchCode: e?.branchCode ?? '—',
        kind: l.kind as LoanKind,
        status: l.status as LoanStatus,
        amount: amounts ? this.amount(l).toString() : null,
        outstanding: amounts ? this.outstanding(l).toString() : null,
        tenor: l.tenor,
        reason: l.reason,
        requestedAt: l.createdAt.toISOString(),
        disbursedAt: l.disbursedAt ? ymd(l.disbursedAt) : null,
        disbursement: d ? { id: d.disbursementId, method: d.disbursement.method as 'TRANSFER' | 'TUNAI', status: d.status as 'PROSES' | 'CAIR' | 'GAGAL', reason: d.reason } : null,
        installments: l.installments.map((i): LoanInstallmentDto => ({ seq: i.seq, dueMonth: i.dueMonth, amount: amounts ? this.crypto.open<string>(i.amountEnc) : null, status: i.status as LoanInstallmentDto['status'], runNo: i.runId ? (runs.get(i.runId) ?? null) : null })),
        defersThisYear: defers.find((x) => x.loanId === l.id)?._count ?? 0,
      };
    });
  }

  // ── Disbursement (Q2 C) ──
  async disburse(actor: Actor, input: LoanDisburseInput): Promise<string> {
    return this.prisma.tx(async (tx) => {
      const cash = await this.accounting.cashAccount(tx, actor.companyId, input.cashAccountId);
      if (!cash.isActive) throw new DomainError('PAYROLL_CASH_ACCOUNT_INACTIVE', `Rekening ${cash.name} tidak aktif.`);
      await this.accounting.assertPeriodOpen(tx, actor.companyId, input.date);
      const loans = await tx.payLoan.findMany({ where: { id: { in: input.loanIds }, companyId: actor.companyId } });
      if (loans.length !== input.loanIds.length || loans.some((l) => l.status !== 'DISETUJUI')) throw new DomainError('PAYROLL_LOAN_STATE_CONFLICT', 'Hanya pinjaman yang sudah disetujui dan belum cair yang bisa dicairkan.');
      if (input.method === 'TRANSFER') {
        const people = new Map((await this.hr.employees(actor.companyId, today(), today(), tx)).map((e) => [e.id, e]));
        const missing = loans.filter((l) => !people.get(l.employeeId)?.bankAccount).map((l) => people.get(l.employeeId)?.name ?? l.employeeId);
        if (missing.length) throw new DomainError('PAYROLL_NO_ACCOUNT', `Rekening belum diisi: ${missing.slice(0, 5).join(', ')}. Cairkan tunai atau lengkapi di HRD.`);
      }
      const id = uuidv7();
      await tx.payLoanDisbursement.create({ data: { id, companyId: actor.companyId, date: new Date(`${input.date}T00:00:00Z`), method: input.method, cashAccountId: cash.id, createdBy: actor.userId, items: { create: loans.map((l) => ({ loanId: l.id, status: 'PROSES' })) } } });
      await tx.payLoan.updateMany({ where: { id: { in: input.loanIds } }, data: { status: 'CAIR_PROSES' } });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'payroll.loan_disbursement', entityId: id, after: { method: input.method, loans: loans.length } });
      return id;
    });
  }

  async markDisbursed(actor: Actor, disbursementId: string, input: LoanDisburseMarkInput): Promise<void> {
    await this.prisma.tx(async (tx) => {
      const d = await tx.payLoanDisbursement.findFirst({ where: { id: disbursementId, companyId: actor.companyId }, include: { items: true } });
      if (!d) throw new DomainError('PAYROLL_LOAN_NOT_FOUND', 'Pencairan tidak ditemukan.');
      const items = d.items.filter((i) => input.loanIds.includes(i.loanId));
      if (items.length !== input.loanIds.length || items.some((i) => i.status !== 'PROSES')) throw new DomainError('PAYROLL_LOAN_STATE_CONFLICT', 'Ada pinjaman yang sudah ditandai.');
      if (input.status === 'GAGAL') {
        if (!input.reason) throw new DomainError('PAYROLL_REASON_REQUIRED', 'Tulis alasan gagal.');
        await tx.payLoanDisbursementItem.updateMany({ where: { disbursementId, loanId: { in: input.loanIds } }, data: { status: 'GAGAL', reason: input.reason } });
        await tx.payLoan.updateMany({ where: { id: { in: input.loanIds } }, data: { status: 'DISETUJUI' } }); // can be disbursed again
        return;
      }
      const date = ymd(d.date);
      const loans = await tx.payLoan.findMany({ where: { id: { in: input.loanIds } } });
      const people = new Map((await this.hr.employees(actor.companyId, date, date, tx)).map((e) => [e.id, e]));
      const byBranch = new Map<string, Money>();
      for (const l of loans) {
        const amount = this.amount(l);
        const plan = schedule({ kind: l.kind as LoanKind, amount: amount.toString(), tenor: l.tenor, firstMonth: firstDueMonth(date) });
        await tx.payLoanInstallment.createMany({ data: plan.map((p) => ({ loanId: l.id, seq: p.seq, dueMonth: p.dueMonth, amountEnc: this.crypto.seal(p.amount), status: 'JADWAL' })) });
        await tx.payLoan.update({ where: { id: l.id }, data: { status: 'BERJALAN', disbursedAt: d.date } });
        const b = people.get(l.employeeId)?.branchId ?? 'unknown';
        byBranch.set(b, (byBranch.get(b) ?? Money.zero()).plus(amount));
      }
      await tx.payLoanDisbursementItem.updateMany({ where: { disbursementId, loanId: { in: input.loanIds } }, data: { status: 'CAIR', reason: null } });
      await this.outbox.add(
        tx,
        makeEvent<PayrollLoanCashPayload>(actor, {
          type: PayrollEvents.LoanDisbursed,
          aggregate: { type: 'PayLoanDisbursement', id: disbursementId, documentNo: `CAIR-${disbursementId.slice(-6).toUpperCase()}` },
          summary: { people: loans.length },
          payload: { refId: disbursementId, refNo: `CAIR-${disbursementId.slice(-6).toUpperCase()}`, date, cashAccountId: d.cashAccountId, byBranch: [...byBranch.entries()].map(([branchId, m]) => ({ branchId, amount: m.toString() })) },
        }),
      );
      await this.audit.record(tx, actor, { action: 'DISBURSE', entity: 'payroll.loan_disbursement', entityId: disbursementId, after: { loans: loans.length } });
    });
  }

  async disbursementFile(actor: Actor, disbursementId: string, format: BankFormat): Promise<BankFile> {
    return this.prisma.tx(async (tx) => {
      const d = await tx.payLoanDisbursement.findFirst({ where: { id: disbursementId, companyId: actor.companyId }, include: { items: true } });
      if (!d || d.method !== 'TRANSFER') throw new DomainError('PAYROLL_LOAN_NOT_FOUND', 'Pencairan transfer tidak ditemukan.');
      const loans = new Map((await tx.payLoan.findMany({ where: { id: { in: d.items.map((i) => i.loanId) } } })).map((l) => [l.id, l]));
      const people = new Map((await this.hr.employees(actor.companyId, today(), today(), tx)).map((e) => [e.id, e]));
      const rows = d.items
        .filter((i) => i.status === 'PROSES')
        .map((i) => {
          const l = loans.get(i.loanId)!;
          const e = people.get(l.employeeId);
          return { employeeCode: e?.code ?? '', name: e?.name ?? '', bankName: e?.bankName ?? null, account: e?.bankAccount ?? '', amount: this.amount(l).toString() };
        });
      if (!rows.length) throw new DomainError('PAYROLL_NOTHING_TO_PAY', 'Semua pinjaman di pencairan ini sudah ditandai.');
      await this.audit.record(tx, actor, { action: 'EXPORT', entity: 'payroll.loan_disbursement', entityId: disbursementId, after: { format, people: rows.length } });
      const f = bankFile(format, { runNo: `CAIR-${d.id.slice(-6).toUpperCase()}`, stage: 1, date: ymd(d.date) }, rows);
      return { ...f, filename: f.filename.replace('-tahap1', '') };
    });
  }

  // ── Early repayment (L7) ──
  async prepay(actor: Actor, loanId: string, input: LoanPrepayInput): Promise<void> {
    await this.prisma.tx(async (tx) => {
      const l = await tx.payLoan.findFirst({ where: { id: loanId, companyId: actor.companyId }, include: { installments: { orderBy: { seq: 'desc' } } } });
      if (!l || l.status !== 'BERJALAN') throw new DomainError('PAYROLL_LOAN_NOT_FOUND', 'Pinjaman berjalan tidak ditemukan.');
      const cash = await this.accounting.cashAccount(tx, actor.companyId, input.cashAccountId);
      await this.accounting.assertPeriodOpen(tx, actor.companyId, input.date);
      let left = Money.of(input.amount).round();
      const outstanding = this.outstanding(l as LoanRow);
      if (!left.greaterThan(0) || left.greaterThan(outstanding.raw.toString())) throw new DomainError('PAYROLL_PREPAY_AMOUNT', `Pelunasan 1 s.d. ${outstanding.format()}.`);
      const paid = left;
      // Last instalments first: the loan ends sooner, monthly instalments stay the same.
      for (const i of l.installments.filter((x) => x.status === 'JADWAL')) {
        if (left.isZero()) break;
        const amt = Money.of(this.crypto.open<string>(i.amountEnc));
        if (!left.lessThan(amt.raw.toString())) {
          await tx.payLoanInstallment.update({ where: { loanId_seq: { loanId, seq: i.seq } }, data: { status: 'LUNAS_CEPAT' } });
          left = left.minus(amt);
        } else {
          await tx.payLoanInstallment.update({ where: { loanId_seq: { loanId, seq: i.seq } }, data: { amountEnc: this.crypto.seal(amt.minus(left).toString()) } });
          left = Money.zero();
        }
      }
      const rest = await tx.payLoanInstallment.count({ where: { loanId, status: 'JADWAL' } });
      if (!rest) await tx.payLoan.update({ where: { id: loanId }, data: { status: 'LUNAS', closedAt: clock.now() } });
      const eventId = uuidv7();
      await tx.payLoanEvent.create({ data: { id: eventId, loanId, kind: 'PELUNASAN', amountEnc: this.crypto.seal(paid.toString()), note: input.note ?? null, createdBy: actor.userId } });
      const e = (await this.hr.employees(actor.companyId, input.date, input.date, tx)).find((x) => x.id === l.employeeId);
      await this.outbox.add(
        tx,
        makeEvent<PayrollLoanCashPayload>(actor, {
          type: PayrollEvents.LoanRepaid,
          aggregate: { type: 'PayLoan', id: loanId, documentNo: `LNS-${eventId.slice(-6).toUpperCase()}` },
          summary: { people: 1 },
          payload: { refId: eventId, refNo: `LNS-${eventId.slice(-6).toUpperCase()}`, date: input.date, cashAccountId: cash.id, byBranch: [{ branchId: e?.branchId ?? cash.branchId, amount: paid.toString() }] },
        }),
      );
      await this.audit.record(tx, actor, { action: 'PREPAY', entity: 'payroll.loan', entityId: loanId, after: { settled: !rest } });
    });
  }

  // ── Payroll run integration (L5, L8) ──
  /** Instalments a run should take: due up to the run's month; everything left for someone leaving. */
  async dueFor(db: Db, companyId: string, employeeIds: string[], month: string, leaving: Set<string>): Promise<Map<string, DueInstallment[]>> {
    const loans = await db.payLoan.findMany({ where: { companyId, employeeId: { in: employeeIds }, status: 'BERJALAN' }, include: { installments: { where: { status: 'JADWAL' }, orderBy: { seq: 'asc' } } } });
    const out = new Map<string, DueInstallment[]>();
    for (const l of loans) {
      for (const i of l.installments) {
        if (i.dueMonth > month && !leaving.has(l.employeeId)) continue;
        const list = out.get(l.employeeId) ?? [];
        list.push({ ref: `${l.id}:${i.seq}`, loanId: l.id, seq: i.seq, label: `Cicilan ${l.kind === 'KASBON' ? 'kasbon' : 'pinjaman'} ${i.seq}/${l.tenor}`, amount: this.crypto.open<string>(i.amountEnc) });
        out.set(l.employeeId, list);
      }
    }
    return out;
  }

  /** On run approval (LN-R04): taken instalments become TERPOTONG; a part left over moves to next month. */
  async recordTaken(tx: Tx, runId: string, month: string, taken: { ref: string; amount: string }[], considered: DueInstallment[]): Promise<void> {
    const got = new Map(taken.map((t) => [t.ref, Money.of(t.amount)]));
    const touched = new Set<string>();
    for (const c of considered) {
      const t = got.get(c.ref) ?? Money.zero();
      const due = Money.of(c.amount);
      touched.add(c.loanId);
      if (!t.lessThan(due.raw.toString())) {
        await tx.payLoanInstallment.update({ where: { loanId_seq: { loanId: c.loanId, seq: c.seq } }, data: { status: 'TERPOTONG', runId } });
        continue;
      }
      const next = addMonths(month, 1);
      if (t.isZero()) {
        await tx.payLoanInstallment.update({ where: { loanId_seq: { loanId: c.loanId, seq: c.seq } }, data: { dueMonth: next } });
        continue;
      }
      const max = (await tx.payLoanInstallment.aggregate({ where: { loanId: c.loanId }, _max: { seq: true } }))._max.seq ?? c.seq;
      await tx.payLoanInstallment.update({ where: { loanId_seq: { loanId: c.loanId, seq: c.seq } }, data: { status: 'TERPOTONG', runId, amountEnc: this.crypto.seal(t.toString()) } });
      await tx.payLoanInstallment.create({ data: { loanId: c.loanId, seq: max + 1, dueMonth: next, amountEnc: this.crypto.seal(due.minus(t).toString()), status: 'JADWAL' } });
    }
    for (const loanId of touched) {
      if (!(await tx.payLoanInstallment.count({ where: { loanId, status: 'JADWAL' } }))) await tx.payLoan.update({ where: { id: loanId }, data: { status: 'LUNAS', closedAt: clock.now() } });
    }
  }

  /** HR view: running loans of people who have left (receivable still open, L8). */
  async leaversOpen(actor: Actor): Promise<LoanDto[]> {
    const all = await this.list(actor, 'BERJALAN');
    const active = new Set((await this.hr.employees(actor.companyId, today(), today())).filter((e) => e.active).map((e) => e.id));
    return all.filter((l) => !active.has(l.employeeId));
  }

  static masked(account: string | null): string | null {
    return account ? maskTail(account) : null;
  }
}
