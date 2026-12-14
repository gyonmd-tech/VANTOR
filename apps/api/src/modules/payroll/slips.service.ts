import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { clock, DomainError } from '@vantor/domain-kit';
import {
  maskTail,
  type A1DetailDto,
  type MySlipDetailDto,
  type MySlipDto,
  type MySlipsDto,
  type PayRunKind,
  type SlipPinSetInput,
} from '@vantor/contracts';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { Actor } from '../../platform/auth/actor.js';
import { HrPayrollFacade } from '../hr/public/payroll.facade.js';
import { PayrollCrypto } from './crypto.js';
import { runLabel, type LineData } from './runs.service.js';
import { PayrollTaxService } from './tax.service.js';

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const MAX_TRIES = 5;
const LOCK_MINUTES = 15;
const SHOWN = ['DIBAYAR_SEBAGIAN', 'DIBAYAR', 'DITUTUP'];

/**
 * An employee's own payslips in Absensi (spec P12, PY-R01): a slip appears once their pay is marked
 * paid; amounts open only with the employee's 6-digit PIN (argon2, locked after 5 wrong tries).
 */
@Injectable()
export class PayrollSlipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly crypto: PayrollCrypto,
    private readonly hr: HrPayrollFacade,
    private readonly tax: PayrollTaxService,
  ) {}

  private assertOn(actor: Actor): void {
    if (actor.modulesOff?.includes('penggajian')) throw new DomainError('PAYROLL_MODULE_OFF_FORBIDDEN', 'Modul Penggajian sedang dimatikan.');
  }

  /** Runs where this employee has been paid, newest first. */
  private async paidRuns(companyId: string, employeeId: string) {
    const items = await this.prisma.payPaymentItem.findMany({ where: { employeeId, status: 'DIBAYAR', payment: { run: { companyId, status: { in: SHOWN } } } }, select: { paidAt: true, payment: { select: { runId: true } } } });
    const paidAt = new Map<string, Date | null>();
    for (const i of items) paidAt.set(i.payment.runId, i.paidAt);
    const runs = await this.prisma.payRun.findMany({ where: { id: { in: [...paidAt.keys()] } }, orderBy: { periodFrom: 'desc' } });
    return runs.map((r) => ({ run: r, paidAt: paidAt.get(r.id) ?? null }));
  }

  private dto(r: { id: string; no: string; kind: string; periodFrom: Date; periodTo: Date; meta?: unknown }, paidAt: Date | null, viewedAt: Date | null): MySlipDto {
    const from = ymd(r.periodFrom);
    const to = ymd(r.periodTo);
    return { runId: r.id, no: r.no, kind: r.kind as PayRunKind, label: runLabel(r.kind, from, to, r.meta), periodFrom: from, periodTo: to, paidAt: paidAt?.toISOString() ?? null, isNew: !viewedAt };
  }

  async list(actor: Actor): Promise<MySlipsDto> {
    this.assertOn(actor);
    const me = await this.hr.self(actor);
    const [runs, pin] = await Promise.all([this.paidRuns(actor.companyId, me.id), this.prisma.paySlipPin.findUnique({ where: { employeeId: me.id } })]);
    const lines = await this.prisma.payRunLine.findMany({ where: { employeeId: me.id, runId: { in: runs.map((x) => x.run.id) } }, select: { runId: true, slipViewedAt: true } });
    const viewed = new Map(lines.map((l) => [l.runId, l.slipViewedAt]));
    const locked =
      pin?.lockedUntil && pin.lockedUntil > clock.now() ? pin.lockedUntil.toISOString() : null;
    const taxSlips = await this.tax.mine(actor.companyId, me.id);
    return {
      hasPin: !!pin,
      lockedUntil: locked,
      slips: runs
        .filter((x) => viewed.has(x.run.id))
        .map((x) => this.dto(x.run, x.paidAt, viewed.get(x.run.id) ?? null)),
      taxSlips,
    };
  }

  async setPin(actor: Actor, input: SlipPinSetInput): Promise<void> {
    this.assertOn(actor);
    const me = await this.hr.self(actor);
    const row = await this.prisma.paySlipPin.findUnique({ where: { employeeId: me.id } });
    if (row) {
      if (!input.currentPin) throw new DomainError('PAYROLL_PIN_CURRENT_REQUIRED', 'Masukkan PIN lama untuk menggantinya.');
      await this.check(row, input.currentPin);
    }
    if (/^(\d)\1{5}$/.test(input.pin) || '0123456789'.includes(input.pin) || '9876543210'.includes(input.pin)) throw new DomainError('PAYROLL_PIN_WEAK', 'PIN terlalu mudah ditebak. Hindari angka sama atau berurutan.');
    const pinHash = await hash(input.pin);
    await this.prisma.tx(async (tx) => {
      await tx.paySlipPin.upsert({ where: { employeeId: me.id }, create: { employeeId: me.id, companyId: actor.companyId, pinHash }, update: { pinHash, failed: 0, lockedUntil: null, updatedAt: clock.now() } });
      await this.audit.record(tx, actor, { action: row ? 'PIN_CHANGE' : 'PIN_SET', entity: 'payroll.slip_pin', entityId: me.id });
    });
  }

  /** Verifies a PIN, counting failures and locking after too many. */
  private async check(row: { employeeId: string; pinHash: string; failed: number; lockedUntil: Date | null }, pin: string): Promise<void> {
    const now = clock.now();
    if (row.lockedUntil && row.lockedUntil > now) throw new DomainError('PAYROLL_PIN_LOCKED_FORBIDDEN', `PIN terkunci karena terlalu sering salah. Coba lagi setelah pukul ${new Date(row.lockedUntil.getTime() + 7 * 3_600_000).toISOString().slice(11, 16)} WIB atau minta HR mereset.`);
    if (await verify(row.pinHash, pin)) {
      if (row.failed) await this.prisma.paySlipPin.update({ where: { employeeId: row.employeeId }, data: { failed: 0, lockedUntil: null } });
      return;
    }
    const failed = row.failed + 1;
    const lock = failed >= MAX_TRIES;
    await this.prisma.paySlipPin.update({ where: { employeeId: row.employeeId }, data: { failed: lock ? 0 : failed, lockedUntil: lock ? new Date(now.getTime() + LOCK_MINUTES * 60_000) : null } });
    throw new DomainError(lock ? 'PAYROLL_PIN_LOCKED_FORBIDDEN' : 'PAYROLL_PIN_WRONG', lock ? `PIN salah ${MAX_TRIES} kali. Slip terkunci ${LOCK_MINUTES} menit.` : `PIN salah. Sisa ${MAX_TRIES - failed} kali percobaan.`);
  }

  /** v0.12.4: the employee opens their own 1721-A1 with the slip PIN. */
  async openTax(actor: Actor, id: string, pin: string): Promise<A1DetailDto> {
    this.assertOn(actor);
    const me = await this.hr.self(actor);
    const row = await this.prisma.paySlipPin.findUnique({ where: { employeeId: me.id } });
    if (!row) throw new DomainError('PAYROLL_PIN_NOT_SET', 'Buat PIN slip dulu.');
    await this.check(row, pin);
    return this.tax.a1Detail(actor, id, { employeeId: me.id });
  }

  async open(actor: Actor, runId: string, pin: string): Promise<MySlipDetailDto> {
    this.assertOn(actor);
    const me = await this.hr.self(actor);
    const row = await this.prisma.paySlipPin.findUnique({ where: { employeeId: me.id } });
    if (!row) throw new DomainError('PAYROLL_PIN_NOT_SET', 'Buat PIN slip dulu.');
    await this.check(row, pin);
    const runs = await this.paidRuns(actor.companyId, me.id);
    const at = runs.findIndex((x) => x.run.id === runId);
    if (at < 0) throw new DomainError('PAYROLL_SLIP_NOT_FOUND', 'Slip tidak ditemukan atau gajinya belum dibayar.');
    const { run, paidAt } = runs[at]!;
    const line = await this.prisma.payRunLine.findUniqueOrThrow({ where: { runId_employeeId: { runId, employeeId: me.id } } });
    const p = this.crypto.open<LineData>(line.dataEnc).payslip;
    const earlier = runs.slice(at + 1).filter((x) => x.run.kind === run.kind).slice(0, 6);
    const earlierLines = await this.prisma.payRunLine.findMany({ where: { employeeId: me.id, runId: { in: earlier.map((x) => x.run.id) } } });
    const history = earlier
      .map((x) => ({ label: runLabel(x.run.kind, ymd(x.run.periodFrom), ymd(x.run.periodTo), x.run.meta), net: this.crypto.open<LineData>(earlierLines.find((l) => l.runId === x.run.id)!.dataEnc).payslip.net }))
      .reverse();
    if (!line.slipViewedAt) await this.prisma.payRunLine.update({ where: { runId_employeeId: { runId, employeeId: me.id } }, data: { slipViewedAt: clock.now() } });
    const att = line.attendance as { present: number; absent: number; lateMinutes: number; overtimeHours: number };
    return {
      ...this.dto(run, paidAt, line.slipViewedAt ?? clock.now()),
      isNew: !line.slipViewedAt,
      name: me.name,
      job: me.positionName,
      bank: me.bankAccount ? `${me.bankName ?? ''} ${maskTail(me.bankAccount)}`.trim() : null,
      attendance: { present: att.present, absent: att.absent, lateMinutes: att.lateMinutes, overtimeHours: att.overtimeHours },
      lines: p.lines.filter((l) => l.kind !== 'EMPLOYER'),
      earnings: p.lines.filter((l) => l.kind === 'EARNING').reduce((a, l) => a + Number(l.amount), 0).toFixed(2),
      deductions: p.lines.filter((l) => l.kind === 'DEDUCTION').reduce((a, l) => a + Number(l.amount), 0).toFixed(2),
      pph21: p.pph21,
      pph21Rate: p.pph21Rate,
      bpjsEmployer: p.bpjsEmployer,
      net: p.net,
      history,
    };
  }

  /** HR clears a forgotten PIN; the employee sets a new one on the next visit. */
  async resetPin(actor: Actor, employeeId: string): Promise<void> {
    await this.prisma.tx(async (tx) => {
      const n = await tx.paySlipPin.deleteMany({ where: { employeeId, companyId: actor.companyId } });
      if (!n.count) throw new DomainError('PAYROLL_PIN_NOT_FOUND', 'Karyawan ini belum membuat PIN slip.');
      await this.audit.record(tx, actor, { action: 'PIN_RESET', entity: 'payroll.slip_pin', entityId: employeeId });
    });
  }
}
