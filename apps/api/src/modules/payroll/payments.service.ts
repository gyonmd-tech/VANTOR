import { Injectable } from '@nestjs/common';
import { clock, DomainError, Money, uuidv7 } from '@vantor/domain-kit';
import { maskTail, P, type BankFormat, type PayItemStatus, type PayPaymentCreateInput, type PayPaymentDto, type PayPaymentMarkInput } from '@vantor/contracts';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { makeEvent } from '../../platform/outbox/domain-event.js';
import type { Actor } from '../../platform/auth/actor.js';
import { AccountingFacade } from '../accounting/public/accounting.facade.js';
import { HrPayrollFacade } from '../hr/public/payroll.facade.js';
import { PayrollEvents, type PayrollPaymentPaidPayload } from './public/events.js';
import { PayrollCrypto } from './crypto.js';
import { PayrollTaxService } from './tax.service.js';
import { PayrollRunsService, type LineData } from './runs.service.js';
import { bankFile, type BankFile } from './bank-files.js';

type Db = Tx | PrismaService;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const PAYABLE = ['DISETUJUI', 'DIBAYAR_SEBAGIAN'];

/**
 * Paying an approved run (spec P8, Q3 C): one or more stages (transfer batch or cash), a bank upload
 * file per stage, per-person paid/failed status, retry of failures in a later stage. Each "paid" mark
 * publishes payroll.PaymentPaid so Accounting settles the salary payable against the bank account.
 */
@Injectable()
export class PayrollPaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly crypto: PayrollCrypto,
    private readonly hr: HrPayrollFacade,
    private readonly accounting: AccountingFacade,
    private readonly runs: PayrollRunsService,
    private readonly tax: PayrollTaxService,
  ) {}

  /** Office cash & bank accounts a salary payment may leave from. */
  cashAccounts(actor: Actor): Promise<{ id: string; code: string; name: string; kind: string }[]> {
    return this.accounting.officeCashAccounts(this.prisma, actor.companyId);
  }

  /** Net pay per employee of a run (only people with something to pay). */
  private async nets(db: Db, runId: string): Promise<Map<string, { net: string; branchId: string }>> {
    const out = new Map<string, { net: string; branchId: string }>();
    for (const l of await db.payRunLine.findMany({ where: { runId } })) {
      const net = this.crypto.open<LineData>(l.dataEnc).payslip.net;
      if (Money.of(net).greaterThan(0)) out.set(l.employeeId, { net, branchId: l.branchId });
    }
    return out;
  }

  async list(actor: Actor, runId: string, db: Db = this.prisma): Promise<PayPaymentDto[]> {
    const run = await this.runs.load(db, actor.companyId, runId);
    const [rows, people] = await Promise.all([db.payPayment.findMany({ where: { runId }, include: { items: true }, orderBy: { stage: 'asc' } }), this.hr.employees(actor.companyId, ymd(run.periodFrom), ymd(run.periodTo), db)]);
    const who = new Map(people.map((p) => [p.id, p]));
    const amounts = actor.permissions.has(P.payroll.amounts);
    return rows.map((p) => ({
      id: p.id,
      runId,
      stage: p.stage,
      date: ymd(p.date),
      method: p.method as 'TRANSFER' | 'TUNAI',
      cashAccountId: p.cashAccountId,
      createdAt: p.createdAt.toISOString(),
      items: p.items
        .map((i) => {
          const e = who.get(i.employeeId);
          return {
            employeeId: i.employeeId,
            name: e?.name ?? '—',
            bankName: e?.bankName ?? null,
            accountMasked: e?.bankAccount ? maskTail(e.bankAccount) : null,
            amount: amounts ? this.crypto.open<string>(i.amountEnc) : null,
            status: i.status as PayItemStatus,
            reason: i.reason,
            paidAt: i.paidAt?.toISOString() ?? null,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    }));
  }

  async create(actor: Actor, runId: string, input: PayPaymentCreateInput): Promise<PayPaymentDto[]> {
    await this.prisma.tx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM payroll.runs WHERE id = ${runId}::uuid FOR UPDATE`;
      const run = await this.runs.load(tx, actor.companyId, runId);
      if (!PAYABLE.includes(run.status)) throw new DomainError('PAYROLL_RUN_NOT_APPROVED_CONFLICT', 'Siklus harus disetujui dulu sebelum dibayar.');
      const cash = await this.accounting.cashAccount(tx, actor.companyId, input.cashAccountId);
      if (!cash.isActive) throw new DomainError('PAYROLL_CASH_ACCOUNT_INACTIVE', `Rekening ${cash.name} tidak aktif.`);
      await this.accounting.assertPeriodOpen(tx, actor.companyId, input.date);

      const nets = await this.nets(tx, runId);
      const taken = new Set((await tx.payPaymentItem.findMany({ where: { payment: { runId }, status: { in: ['TERTUNDA', 'DIBAYAR'] } }, select: { employeeId: true } })).map((i) => i.employeeId));
      const open = [...nets.keys()].filter((id) => !taken.has(id));
      const ids = input.employeeIds.length ? input.employeeIds : open;
      const bad = ids.filter((id) => !open.includes(id));
      if (bad.length) throw new DomainError('PAYROLL_ALREADY_PAID_CONFLICT', `${bad.length} karyawan sudah dibayar, sedang diproses, atau tidak punya gaji bersih di siklus ini.`);
      if (!ids.length) throw new DomainError('PAYROLL_NOTHING_TO_PAY', 'Tidak ada gaji yang belum dibayar.');
      if (input.method === 'TRANSFER') {
        const people = new Map((await this.hr.employees(actor.companyId, ymd(run.periodFrom), ymd(run.periodTo), tx)).map((p) => [p.id, p]));
        const noAccount = ids.filter((id) => !people.get(id)?.bankAccount).map((id) => people.get(id)?.name ?? id);
        if (noAccount.length) throw new DomainError('PAYROLL_NO_ACCOUNT', `Rekening belum diisi: ${noAccount.slice(0, 5).join(', ')}${noAccount.length > 5 ? ` dan ${noAccount.length - 5} lainnya` : ''}. Bayar tunai atau lengkapi di HRD.`);
      }
      const stage = ((await tx.payPayment.aggregate({ where: { runId }, _max: { stage: true } }))._max.stage ?? 0) + 1;
      const id = uuidv7();
      await tx.payPayment.create({
        data: {
          id,
          runId,
          stage,
          date: new Date(`${input.date}T00:00:00Z`),
          method: input.method,
          cashAccountId: cash.id,
          createdBy: actor.userId,
          items: { create: ids.map((employeeId) => ({ employeeId, amountEnc: this.crypto.seal(nets.get(employeeId)!.net), status: 'TERTUNDA' })) },
        },
      });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'payroll.payment', entityId: id, after: { run: run.no, stage, method: input.method, people: ids.length } });
    });
    return this.list(actor, runId);
  }

  async mark(actor: Actor, paymentId: string, input: PayPaymentMarkInput): Promise<PayPaymentDto[]> {
    const runId = await this.prisma.tx(async (tx) => {
      const pay = await tx.payPayment.findUnique({ where: { id: paymentId } });
      if (!pay) throw new DomainError('PAYROLL_PAYMENT_NOT_FOUND', 'Tahap pembayaran tidak ditemukan.');
      await tx.$queryRaw`SELECT id FROM payroll.runs WHERE id = ${pay.runId}::uuid FOR UPDATE`;
      const run = await this.runs.load(tx, actor.companyId, pay.runId);
      if (!PAYABLE.includes(run.status)) throw new DomainError('PAYROLL_RUN_NOT_APPROVED_CONFLICT', 'Siklus ini tidak sedang dalam pembayaran.');
      const items = await tx.payPaymentItem.findMany({ where: { paymentId, employeeId: { in: input.employeeIds } } });
      if (items.length !== input.employeeIds.length) throw new DomainError('PAYROLL_LINE_NOT_FOUND', 'Ada karyawan yang tidak ada di tahap ini.');
      const allowed = input.status === 'DIBAYAR' ? ['TERTUNDA', 'GAGAL'] : ['TERTUNDA'];
      const wrong = items.filter((i) => !allowed.includes(i.status));
      if (wrong.length) throw new DomainError('PAYROLL_ITEM_STATE_CONFLICT', `${wrong.length} karyawan sudah ditandai ${wrong[0]!.status === 'DIBAYAR' ? 'dibayar' : 'gagal'}.`);
      if (input.status === 'GAGAL' && !input.reason) throw new DomainError('PAYROLL_REASON_REQUIRED', 'Tulis alasan gagal (mis. rekening tidak aktif).');
      if (input.status === 'DIBAYAR' && items.some((i) => i.status === 'GAGAL')) {
        // A failed person paid later must not also be paid again in another stage.
        const again = await tx.payPaymentItem.count({ where: { payment: { runId: pay.runId }, employeeId: { in: items.filter((i) => i.status === 'GAGAL').map((i) => i.employeeId) }, status: { in: ['TERTUNDA', 'DIBAYAR'] } } });
        if (again) throw new DomainError('PAYROLL_ALREADY_PAID_CONFLICT', 'Karyawan ini sudah masuk tahap pembayaran lain.');
      }

      const now = clock.now();
      if (input.status === 'GAGAL') {
        await tx.payPaymentItem.updateMany({ where: { paymentId, employeeId: { in: input.employeeIds } }, data: { status: 'GAGAL', reason: input.reason ?? null } });
      } else {
        const branches = new Map((await tx.payRunLine.findMany({ where: { runId: pay.runId, employeeId: { in: input.employeeIds } }, select: { employeeId: true, branchId: true } })).map((l) => [l.employeeId, l.branchId]));
        const byBranch = new Map<string, Money>();
        for (const i of items) {
          const b = branches.get(i.employeeId)!;
          byBranch.set(b, (byBranch.get(b) ?? Money.zero()).plus(this.crypto.open<string>(i.amountEnc)));
        }
        const event = makeEvent<PayrollPaymentPaidPayload>(actor, {
          type: PayrollEvents.PaymentPaid,
          aggregate: { type: 'PayPayment', id: paymentId, documentNo: run.no },
          summary: { stage: pay.stage, people: items.length },
          payload: { runId: run.id, runNo: run.no, paymentId, stage: pay.stage, date: ymd(pay.date), cashAccountId: pay.cashAccountId, byBranch: [...byBranch.entries()].map(([branchId, m]) => ({ branchId, amount: m.toString() })) },
        });
        await tx.payPaymentItem.updateMany({ where: { paymentId, employeeId: { in: input.employeeIds } }, data: { status: 'DIBAYAR', reason: null, paidAt: now, eventId: event.id } });
        await this.outbox.add(tx, event);
      }

      // Run status follows the people paid.
      const nets = await this.nets(tx, run.id);
      const paid = new Set((await tx.payPaymentItem.findMany({ where: { payment: { runId: run.id }, status: 'DIBAYAR' }, select: { employeeId: true } })).map((i) => i.employeeId));
      const all = [...nets.keys()].every((id) => paid.has(id));
      const status = all ? 'DIBAYAR' : paid.size ? 'DIBAYAR_SEBAGIAN' : run.status;
      if (status !== run.status)
        await tx.payRun.update({
          where: { id: run.id },
          data: { status, paidAt: all ? now : null },
        });
      // v0.12.4 R4: final pay of the year (or of someone leaving) issues / revises their 1721-A1.
      if (input.status === 'DIBAYAR') await this.tax.onPaid(tx, actor, run, input.employeeIds);
      await this.audit.record(tx, actor, {
        action: input.status === 'DIBAYAR' ? 'PAY' : 'PAY_FAIL',
        entity: 'payroll.payment',
        entityId: paymentId,
        after: { people: input.employeeIds.length, reason: input.reason ?? null },
      });
      return run.id;
    });
    return this.list(actor, runId);
  }

  /** Upload file for a transfer stage (pending items). Logged: it carries account numbers. */
  async file(actor: Actor, paymentId: string, format: BankFormat): Promise<BankFile> {
    return this.prisma.tx(async (tx) => {
      const pay = await tx.payPayment.findUnique({ where: { id: paymentId }, include: { items: true } });
      if (!pay) throw new DomainError('PAYROLL_PAYMENT_NOT_FOUND', 'Tahap pembayaran tidak ditemukan.');
      const run = await this.runs.load(tx, actor.companyId, pay.runId);
      if (pay.method !== 'TRANSFER') throw new DomainError('PAYROLL_NOT_TRANSFER', 'Tahap ini dibayar tunai — tidak ada file bank.');
      const people = new Map((await this.hr.employees(actor.companyId, ymd(run.periodFrom), ymd(run.periodTo), tx)).map((p) => [p.id, p]));
      const rows = pay.items
        .filter((i) => i.status === 'TERTUNDA')
        .map((i) => {
          const e = people.get(i.employeeId);
          return { employeeCode: e?.code ?? '', name: e?.name ?? '', bankName: e?.bankName ?? null, account: e?.bankAccount ?? '', amount: this.crypto.open<string>(i.amountEnc) };
        });
      if (!rows.length) throw new DomainError('PAYROLL_NOTHING_TO_PAY', 'Semua orang di tahap ini sudah ditandai.');
      await this.audit.record(tx, actor, { action: 'EXPORT', entity: 'payroll.payment', entityId: paymentId, after: { format, people: rows.length } });
      return bankFile(format, { runNo: run.no, stage: pay.stage, date: ymd(pay.date) }, rows);
    });
  }
}
