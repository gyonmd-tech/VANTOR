import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import {
  annualEntitlement,
  carryOver,
  leaveBalance,
  leaveDays,
  type AdjustLeaveInput,
  type LeaveBalanceDto,
  type LeaveLedgerEntryDto,
  type LeaveTypeDto,
  type LeaveTypeInput,
  type LeaveTypeUpdateInput,
  type LedgerKind,
} from '@vantor/contracts';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { Actor } from '../../platform/auth/actor.js';
import { addDays, day as dbDate, ymd } from './schedule.service.js';
import { todayWib } from './org.service.js';

type Db = Tx | PrismaService;
type TypeRow = Prisma.HrLeaveTypeGetPayload<object>;
export const ANNUAL = 'TAHUNAN';
const num = (d: Prisma.Decimal | null) => (d === null ? null : Number(d));

export const toLeaveType = (t: TypeRow): LeaveTypeDto => ({
  id: t.id,
  code: t.code,
  name: t.name,
  color: t.color,
  quotaDays: num(t.quotaDays),
  quotaLabel: t.quotaLabel,
  deductsAnnual: t.deductsAnnual,
  proof: t.proof,
  appliesTo: t.appliesTo as LeaveTypeDto['appliesTo'],
  eligibleAfterMonths: t.eligibleAfterMonths,
  prorata: t.prorata,
  carryMax: Number(t.carryMax),
  carryExpires: t.carryExpires,
  allowNegative: t.allowNegative,
  allowHalfDay: t.allowHalfDay,
  noticeDays: t.noticeDays,
  maxConsecutive: t.maxConsecutive,
  active: t.active,
  note: t.note,
});

/** How a leave type shows on an attendance day. */
export const dayStatusOf = (t: { code: string; deductsAnnual: boolean }): 'CUTI' | 'SAKIT' | 'IZIN' => (t.code === 'SAKIT' ? 'SAKIT' : t.deductsAnnual || t.code === ANNUAL ? 'CUTI' : 'IZIN');

type LedgerRow = { id: string; employeeId: string; leaveTypeId: string; date: Date; amount: Prisma.Decimal; kind: string; note: string; byName: string; requestId: string | null };
const toEntry = (r: LedgerRow): LeaveLedgerEntryDto => ({ id: r.id, employeeId: r.employeeId, leaveTypeId: r.leaveTypeId, date: ymd(r.date), amount: Number(r.amount), kind: r.kind as LedgerKind, note: r.note, by: r.byName, requestId: r.requestId });

/** HRD › Cuti (H6): leave types and the ledger (HR-R06 — a balance is only the sum of its rows). */
@Injectable()
export class HrLeaveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ── Types ─────────────────────────────────────────────────────────────────────────────────
  async types(companyId: string, db: Db = this.prisma): Promise<LeaveTypeDto[]> {
    return (await db.hrLeaveType.findMany({ where: { companyId }, orderBy: [{ active: 'desc' }, { createdAt: 'asc' }] })).map(toLeaveType);
  }

  async type(db: Db, companyId: string, id: string): Promise<TypeRow> {
    const t = await db.hrLeaveType.findFirst({ where: { id, companyId } });
    if (!t) throw new DomainError('HR_LEAVE_TYPE_NOT_FOUND', 'Jenis cuti tidak ditemukan.');
    return t;
  }

  async annualType(db: Db, companyId: string): Promise<TypeRow | null> {
    return db.hrLeaveType.findUnique({ where: { companyId_code: { companyId, code: ANNUAL } } });
  }

  async createType(actor: Actor, b: LeaveTypeInput): Promise<LeaveTypeDto> {
    return this.prisma.tx(async (tx) => {
      if (await tx.hrLeaveType.findUnique({ where: { companyId_code: { companyId: actor.companyId, code: b.code } } })) throw new DomainError('HR_LEAVE_TYPE_CONFLICT', `Kode ${b.code} sudah dipakai.`);
      const row = await tx.hrLeaveType.create({ data: { id: uuidv7(), companyId: actor.companyId, ...b } as Prisma.HrLeaveTypeUncheckedCreateInput });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.leave_type', entityId: row.id, after: toLeaveType(row) });
      return toLeaveType(row);
    });
  }

  async updateType(actor: Actor, id: string, b: LeaveTypeUpdateInput): Promise<LeaveTypeDto> {
    return this.prisma.tx(async (tx) => {
      const before = await this.type(tx, actor.companyId, id);
      if (b.code && b.code !== before.code) throw new DomainError('HR_LEAVE_TYPE_INVALID', 'Kode jenis cuti tidak bisa diubah (dipakai di buku saldo).');
      const data = Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) as Prisma.HrLeaveTypeUpdateInput;
      const row = await tx.hrLeaveType.update({ where: { id }, data });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'hr.leave_type', entityId: id, before: toLeaveType(before), after: toLeaveType(row) });
      return toLeaveType(row);
    });
  }

  // ── Ledger ────────────────────────────────────────────────────────────────────────────────
  /**
   * Yearly rows for the annual type, made once (ref keeps them unique): last year's leftover is
   * carried up to carryMax (the rest lapses on 1 January), this year's entitlement is granted, and
   * carried days still unused after `carryExpires` lapse then.
   */
  async ensureYear(db: Db, companyId: string, employeeId: string, today = todayWib()): Promise<void> {
    const t = await this.annualType(db, companyId);
    const e = await db.hrEmployee.findFirst({ where: { id: employeeId, companyId }, select: { joinDate: true } });
    if (!t || !e || t.quotaDays === null) return;
    const year = Number(today.slice(0, 4));
    const joinYear = e.joinDate.getUTCFullYear();
    const existing = new Set((await db.hrLeaveLedger.findMany({ where: { employeeId, leaveTypeId: t.id, ref: { not: null } }, select: { ref: true } })).map((r) => r.ref));
    const add = async (ref: string, date: string, amount: number, kind: LedgerKind, note: string, keepZero = false) => {
      if (existing.has(ref) || (amount === 0 && !keepZero)) return;
      await db.hrLeaveLedger.createMany({ data: [{ id: uuidv7(), companyId, employeeId, leaveTypeId: t.id, date: dbDate(date), amount, kind, note, byName: 'Sistem', ref }], skipDuplicates: true });
      existing.add(ref);
    };
    // Leftover at the end of a year: every posted row dated up to 31 December.
    const leftAt = async (y: number) =>
      (await db.hrLeaveLedger.findMany({ where: { employeeId, leaveTypeId: t.id, date: { lte: dbDate(`${y}-12-31`) }, kind: { not: 'PENDING' } }, select: { amount: true } })).reduce((a, r) => a + Number(r.amount), 0);
    const quota = Number(t.quotaDays);
    const first = Math.max(joinYear, year - 1);
    for (let y = first; y <= year; y += 1) {
      if (y > first && !existing.has(`CARRY:${y}`)) {
        // Year-end of y-1. The balance is the sum of all rows, so the leftover is already counted:
        // only what exceeds carryMax lapses; the CARRY row (0 days) just shows what came along.
        const left = await leftAt(y - 1);
        if (left > 0) {
          const c = carryOver(left, Number(t.carryMax));
          await add(`CARRY:${y}`, `${y}-01-01`, 0, 'CARRY', `Sisa ${y - 1}: ${c.carried} hari dibawa ke ${y}`, true);
          await add(`LAPSE:${y}`, `${y}-01-01`, -c.lapsed, 'EXPIRE', `Sisa ${y - 1} hangus (lebih dari ${Number(t.carryMax)} hari)`);
        }
      }
      const g = annualEntitlement({ joinDate: ymd(e.joinDate), year: y, quotaDays: quota, eligibleAfterMonths: t.eligibleAfterMonths, prorata: t.prorata });
      if (g.days > 0) await add(`GRANT:${y}`, y === Number(g.eligibleFrom.slice(0, 4)) ? g.eligibleFrom : `${y}-01-01`, g.days, 'GRANT', `Jatah ${t.name.toLowerCase()} ${y}${g.days < quota ? ' (prorata)' : ''}`);
    }
    // Carried days not used by the expiry date lapse (leave taken from 1 January uses them first).
    if (t.carryExpires && year > first && existing.has(`CARRY:${year}`) && !existing.has(`CARRYEXP:${year}`)) {
      const exp = `${year}-${t.carryExpires}`;
      if (today > exp) {
        const carried = carryOver(Math.max(0, await leftAt(year - 1)), Number(t.carryMax)).carried;
        const used = (await db.hrLeaveLedger.findMany({ where: { employeeId, leaveTypeId: t.id, kind: 'USE', date: { gte: dbDate(`${year}-01-01`), lte: dbDate(exp) } }, select: { amount: true } })).reduce((a, r) => a - Number(r.amount), 0);
        await add(`CARRYEXP:${year}`, exp, -Math.max(0, carried - used), 'EXPIRE', `Sisa ${year - 1} yang dibawa hangus ${t.carryExpires.split('-').reverse().join('/')}`);
      }
    }
  }

  async balance(companyId: string, employeeId: string, leaveTypeId?: string, db: Db = this.prisma): Promise<LeaveBalanceDto> {
    const typeId = leaveTypeId ?? (await this.annualType(db, companyId))?.id;
    if (!typeId) return { entries: [], balance: 0, pending: 0, afterPending: 0 };
    await this.ensureYear(db, companyId, employeeId);
    const rows = await db.hrLeaveLedger.findMany({ where: { companyId, employeeId, leaveTypeId: typeId }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] });
    const entries = rows.map(toEntry);
    return { entries, ...leaveBalance(entries, todayWib()) };
  }

  async adjust(actor: Actor, b: AdjustLeaveInput): Promise<LeaveBalanceDto> {
    await this.prisma.tx(async (tx) => {
      await this.type(tx, actor.companyId, b.leaveTypeId);
      if (!(await tx.hrEmployee.findFirst({ where: { id: b.employeeId, companyId: actor.companyId } }))) throw new DomainError('HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan.');
      const id = uuidv7();
      await tx.hrLeaveLedger.create({ data: { id, companyId: actor.companyId, employeeId: b.employeeId, leaveTypeId: b.leaveTypeId, date: dbDate(todayWib()), amount: b.amount, kind: 'ADJUST', note: `Penyesuaian: ${b.note}`, byName: actor.fullName, createdBy: actor.userId } });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.leave_ledger', entityId: id, after: { employeeId: b.employeeId, amount: b.amount, note: b.note } });
    });
    return this.balance(actor.companyId, b.employeeId, b.leaveTypeId);
  }

  /** Work days in a leave: days with a published shift that are not holidays. */
  async workDays(db: Db, companyId: string, employeeId: string, from: string, to: string, halfDay = false): Promise<number> {
    const [sched, hol] = await Promise.all([
      db.hrScheduleEntry.findMany({ where: { employeeId, date: { gte: dbDate(from), lte: dbDate(to) }, shiftId: { not: null } }, select: { date: true } }),
      db.hrHoliday.findMany({ where: { companyId, date: { gte: dbDate(from), lte: dbDate(to) } }, select: { date: true } }),
    ]);
    const work = new Set(sched.map((s) => ymd(s.date)));
    const off = new Set(hol.map((h) => ymd(h.date)));
    return leaveDays(from, to, (d) => work.has(d) && !off.has(d), halfDay).workDays;
  }

  /**
   * Checks a leave against its type's rules and the balance; returns the work days it takes.
   * `byHr` skips notice and balance checks (HR records sick leave after the fact, etc.).
   */
  async check(db: Db, companyId: string, employeeId: string, b: { leaveTypeId: string; from: string; to: string; halfDay?: boolean }, o: { byHr: boolean; excludeRequestId?: string }): Promise<{ type: TypeRow; days: number }> {
    const t = await this.type(db, companyId, b.leaveTypeId);
    const e = await db.hrEmployee.findFirst({ where: { id: employeeId, companyId } });
    if (!e) throw new DomainError('HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan.');
    if (!t.active) throw new DomainError('HR_LEAVE_INVALID', `${t.name} sedang tidak dipakai.`);
    if (t.appliesTo !== 'SEMUA' && t.appliesTo !== e.gender) throw new DomainError('HR_LEAVE_INVALID', `${t.name} tidak berlaku untukmu.`);
    if (b.halfDay && (!t.allowHalfDay || b.from !== b.to)) throw new DomainError('HR_LEAVE_INVALID', 'Setengah hari hanya untuk satu tanggal dan jenis yang mengizinkannya.');
    const today = todayWib();
    if (!o.byHr && t.noticeDays > 0 && b.from < addDays(today, t.noticeDays)) throw new DomainError('HR_LEAVE_INVALID', `${t.name} diajukan paling lambat ${t.noticeDays} hari sebelumnya.`);
    if (!o.byHr && b.from < addDays(today, -7)) throw new DomainError('HR_LEAVE_INVALID', 'Tanggalnya sudah lewat lebih dari seminggu — minta HR mencatatnya.');
    const months = (Number(today.slice(0, 4)) - e.joinDate.getUTCFullYear()) * 12 + Number(today.slice(5, 7)) - 1 - e.joinDate.getUTCMonth();
    if (!o.byHr && months < t.eligibleAfterMonths) throw new DomainError('HR_LEAVE_INVALID', `${t.name} berlaku setelah ${t.eligibleAfterMonths} bulan bekerja.`);
    const days = await this.workDays(db, companyId, employeeId, b.from, b.to, b.halfDay);
    if (days <= 0) throw new DomainError('HR_LEAVE_INVALID', 'Tanggal itu bukan hari kerjamu (libur atau tanpa shift).');
    if (t.maxConsecutive && days > t.maxConsecutive) throw new DomainError('HR_LEAVE_INVALID', `${t.name} paling lama ${t.maxConsecutive} hari sekali ambil.`);

    const overlap = await db.hrRequest.findFirst({ where: { employeeId, kind: 'CUTI', status: { in: ['MENUNGGU', 'DISETUJUI'] }, dateFrom: { lte: dbDate(b.to) }, dateTo: { gte: dbDate(b.from) }, id: o.excludeRequestId ? { not: o.excludeRequestId } : undefined } });
    if (overlap) throw new DomainError('HR_LEAVE_CONFLICT', 'Sudah ada pengajuan cuti di tanggal itu.');

    if (t.deductsAnnual && !o.byHr) {
      const annual = await this.annualType(db, companyId);
      if (annual) {
        const bal = await this.balance(companyId, employeeId, annual.id, db);
        if (bal.afterPending - days < 0 && !t.allowNegative) throw new DomainError('HR_LEAVE_BALANCE', `Sisa cuti kamu ${bal.afterPending} hari, pengajuan ini butuh ${days}. Pilih tanggal yang lebih sedikit, atau ajukan sisanya sebagai izin.`);
      }
    } else if (!t.deductsAnnual && t.quotaDays !== null && t.code !== ANNUAL) {
      // A quota per year for its own type (e.g. menikah 3 hari): this year's approved + waiting.
      const y = b.from.slice(0, 4);
      const taken = await db.hrRequest.findMany({ where: { employeeId, kind: 'CUTI', status: { in: ['MENUNGGU', 'DISETUJUI'] }, dateFrom: { gte: dbDate(`${y}-01-01`), lte: dbDate(`${y}-12-31`) }, payload: { path: ['leave', 'leaveTypeId'], equals: t.id } }, select: { payload: true } });
      const used = taken.reduce((a, r) => a + Number(((r.payload as { leave?: { days?: number } }).leave?.days ?? 0)), 0);
      if (used + days > Number(t.quotaDays)) throw new DomainError('HR_LEAVE_BALANCE', `${t.name} paling banyak ${Number(t.quotaDays)} hari setahun; sudah dipakai/diajukan ${used}.`);
    }
    return { type: t, days };
  }

  /** A waiting request holds its days as PENDING (shown apart from the balance). */
  async hold(tx: Tx, actor: Actor, employeeId: string, requestId: string, t: TypeRow, from: string, to: string, days: number, byName: string): Promise<void> {
    if (!t.deductsAnnual) return;
    const annual = await this.annualType(tx, actor.companyId);
    if (!annual) return;
    await tx.hrLeaveLedger.create({ data: { id: uuidv7(), companyId: actor.companyId, employeeId, leaveTypeId: annual.id, date: dbDate(todayWib()), amount: -days, kind: 'PENDING', note: `${t.name} ${from} – ${to} (menunggu)`, byName, createdBy: actor.userId, requestId } });
  }

  /** Approved: the held days become USE; leave recorded by HR posts directly. */
  async post(tx: Tx, actor: Actor, employeeId: string, requestId: string, t: TypeRow, from: string, to: string, days: number, note?: string): Promise<void> {
    if (!t.deductsAnnual) return;
    const annual = await this.annualType(tx, actor.companyId);
    if (!annual) return;
    // Dated when it was approved (or the first leave day if earlier) so the remaining balance shows it at once.
    const date = dbDate(from < todayWib() ? from : todayWib());
    const held = await tx.hrLeaveLedger.findFirst({ where: { requestId, kind: 'PENDING' } });
    if (held) await tx.hrLeaveLedger.update({ where: { id: held.id }, data: { kind: 'USE', date, note: `${t.name} ${from} – ${to}` } });
    else await tx.hrLeaveLedger.create({ data: { id: uuidv7(), companyId: actor.companyId, employeeId, leaveTypeId: annual.id, date, amount: -days, kind: 'USE', note: note ?? `${t.name} ${from} – ${to}`, byName: actor.fullName, createdBy: actor.userId, requestId } });
  }

  /** Rejected or cancelled while waiting: the held days are released. */
  async release(tx: Tx, requestId: string): Promise<void> {
    await tx.hrLeaveLedger.deleteMany({ where: { requestId, kind: 'PENDING' } });
  }
}
