import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import type { CopyWeekInput, HolidayDto, HolidayInput, ScheduleDraftDto, ScheduleEntryDto, ScheduleSetInput, ShiftDto, ShiftInput, ShiftUpdateInput } from '@vantor/contracts';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { Actor } from '../../platform/auth/actor.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { HrEvents, hrEvent } from './public/office.facade.js';

export const day = (s: string) => new Date(`${s}T00:00:00Z`);
export const ymd = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => ymd(new Date(day(s).getTime() + n * 86_400_000));
const MAX_RANGE_DAYS = 93;

type ShiftRow = { id: string; code: string; name: string; start: string; end: string; breakStart: string | null; breakMinutes: number; color: string; overtime: boolean; archived: boolean };
export const toShift = (s: ShiftRow): ShiftDto => ({ id: s.id, code: s.code, name: s.name, start: s.start, end: s.end, breakStart: s.breakStart, breakMinutes: s.breakMinutes, color: s.color, overtime: s.overtime, archived: s.archived });
export const toHoliday = (h: { date: Date; name: string; kind: string }): HolidayDto => ({ date: ymd(h.date), name: h.name, kind: h.kind as HolidayDto['kind'] });

type Cell = { employeeId: string; date: string; shiftId: string | null };

/** HRD › Jadwal (H4): shifts, the holiday calendar, and the schedule — HR edits a draft, "Terbitkan" publishes it. */
@Injectable()
export class HrScheduleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  // ── Shifts ────────────────────────────────────────────────────────────────────────────────
  async shifts(companyId: string): Promise<ShiftDto[]> {
    return (await this.prisma.hrShift.findMany({ where: { companyId }, orderBy: { code: 'asc' } })).map(toShift);
  }

  async createShift(actor: Actor, b: ShiftInput): Promise<ShiftDto> {
    return this.prisma.tx(async (tx) => {
      const code = b.code.toUpperCase();
      if (await tx.hrShift.findUnique({ where: { companyId_code: { companyId: actor.companyId, code } } })) throw new DomainError('HR_SHIFT_CODE_CONFLICT', `Kode shift ${code} sudah dipakai.`);
      const row = await tx.hrShift.create({ data: { id: uuidv7(), companyId: actor.companyId, code, name: b.name, start: b.start, end: b.end, breakStart: b.breakStart ?? null, breakMinutes: b.breakMinutes ?? 60, color: b.color ?? '#5B6270', overtime: b.overtime ?? false } });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.shift', entityId: row.id, after: toShift(row) });
      return toShift(row);
    });
  }

  async updateShift(actor: Actor, id: string, b: ShiftUpdateInput): Promise<ShiftDto> {
    return this.prisma.tx(async (tx) => {
      const before = await tx.hrShift.findFirst({ where: { id, companyId: actor.companyId } });
      if (!before) throw new DomainError('HR_SHIFT_NOT_FOUND', 'Shift tidak ditemukan.');
      const code = b.code?.toUpperCase();
      if (code && code !== before.code && (await tx.hrShift.findUnique({ where: { companyId_code: { companyId: actor.companyId, code } } }))) throw new DomainError('HR_SHIFT_CODE_CONFLICT', `Kode shift ${code} sudah dipakai.`);
      const data = Object.fromEntries(Object.entries({ ...b, code }).filter(([, v]) => v !== undefined)) as Prisma.HrShiftUpdateInput;
      const row = await tx.hrShift.update({ where: { id }, data });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'hr.shift', entityId: id, before: toShift(before), after: toShift(row) });
      return toShift(row);
    });
  }

  // ── Holiday calendar ──────────────────────────────────────────────────────────────────────
  async holidays(companyId: string, from?: string, to?: string): Promise<HolidayDto[]> {
    const rows = await this.prisma.hrHoliday.findMany({ where: { companyId, date: { gte: from ? day(from) : undefined, lte: to ? day(to) : undefined } }, orderBy: { date: 'asc' } });
    return rows.map(toHoliday);
  }

  async addHoliday(actor: Actor, b: HolidayInput): Promise<HolidayDto[]> {
    await this.prisma.tx(async (tx) => {
      if (await tx.hrHoliday.findUnique({ where: { companyId_date: { companyId: actor.companyId, date: day(b.date) } } })) throw new DomainError('HR_HOLIDAY_CONFLICT', 'Tanggal itu sudah ada di kalender.');
      await tx.hrHoliday.create({ data: { companyId: actor.companyId, date: day(b.date), name: b.name, kind: b.kind } });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.holiday', entityId: b.date, after: b });
    });
    return this.holidays(actor.companyId);
  }

  async removeHoliday(actor: Actor, date: string): Promise<HolidayDto[]> {
    await this.prisma.tx(async (tx) => {
      const row = await tx.hrHoliday.findUnique({ where: { companyId_date: { companyId: actor.companyId, date: day(date) } } });
      if (!row) throw new DomainError('HR_HOLIDAY_NOT_FOUND', 'Tanggal itu tidak ada di kalender.');
      await tx.hrHoliday.delete({ where: { companyId_date: { companyId: actor.companyId, date: day(date) } } });
      await this.audit.record(tx, actor, { action: 'DELETE', entity: 'hr.holiday', entityId: date, before: toHoliday(row) });
    });
    return this.holidays(actor.companyId);
  }

  // ── Schedule ──────────────────────────────────────────────────────────────────────────────
  private range(from: string, to: string) {
    if (to < from) throw new DomainError('HR_RANGE_INVALID', 'Tanggal akhir sebelum tanggal awal.');
    if ((day(to).getTime() - day(from).getTime()) / 86_400_000 > MAX_RANGE_DAYS) throw new DomainError('HR_RANGE_INVALID', `Rentang paling panjang ${MAX_RANGE_DAYS} hari.`);
    return { gte: day(from), lte: day(to) };
  }

  /** HR view: the draft where there is one, else the published shift. */
  async schedule(actor: Actor, from: string, to: string, employeeIds?: string[]): Promise<ScheduleEntryDto[]> {
    const rows = await this.prisma.hrScheduleEntry.findMany({ where: { companyId: actor.companyId, date: this.range(from, to), employeeId: employeeIds?.length ? { in: employeeIds } : undefined }, orderBy: [{ date: 'asc' }] });
    return rows.map((r) => ({ employeeId: r.employeeId, date: ymd(r.date), shiftId: r.draft ? r.draftShiftId : r.shiftId }));
  }

  /** What an employee sees: published only. */
  async published(companyId: string, employeeIds: string[], from: string, to: string): Promise<ScheduleEntryDto[]> {
    const rows = await this.prisma.hrScheduleEntry.findMany({ where: { companyId, employeeId: { in: employeeIds }, date: this.range(from, to) }, orderBy: [{ date: 'asc' }] });
    return rows.map((r) => ({ employeeId: r.employeeId, date: ymd(r.date), shiftId: r.shiftId }));
  }

  async draft(companyId: string): Promise<ScheduleDraftDto> {
    const [rows, last] = await Promise.all([
      this.prisma.hrScheduleEntry.findMany({ where: { companyId, draft: true }, orderBy: [{ date: 'asc' }], take: 5000 }),
      this.prisma.hrSchedulePublication.findFirst({ where: { companyId }, orderBy: { publishedAt: 'desc' } }),
    ]);
    return { changes: rows.map((r) => ({ employeeId: r.employeeId, date: ymd(r.date), from: r.shiftId, to: r.draftShiftId })), publishedAt: last?.publishedAt.toISOString() ?? null };
  }

  private async assertCells(tx: Tx, companyId: string, cells: Cell[]): Promise<void> {
    const empIds = [...new Set(cells.map((c) => c.employeeId))];
    const shiftIds = [...new Set(cells.map((c) => c.shiftId).filter((x): x is string => !!x))];
    const [emps, shifts] = await Promise.all([
      tx.hrEmployee.findMany({ where: { companyId, id: { in: empIds }, active: true }, select: { id: true } }),
      shiftIds.length ? tx.hrShift.findMany({ where: { companyId, id: { in: shiftIds }, archived: false }, select: { id: true } }) : Promise.resolve([]),
    ]);
    if (emps.length !== empIds.length) throw new DomainError('HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan atau sudah keluar.');
    if (shifts.length !== shiftIds.length) throw new DomainError('HR_SHIFT_NOT_FOUND', 'Shift tidak ditemukan atau sudah diarsipkan.');
  }

  /** Writes cells into the draft; a cell set back to its published value stops being a change. */
  private async writeDraft(tx: Tx, actor: Actor, cells: Cell[]): Promise<number> {
    if (!cells.length) return 0;
    const existing = await tx.hrScheduleEntry.findMany({ where: { companyId: actor.companyId, OR: cells.map((c) => ({ employeeId: c.employeeId, date: day(c.date) })) } });
    const byKey = new Map(existing.map((r) => [`${r.employeeId}|${ymd(r.date)}`, r]));
    let changed = 0;
    for (const c of cells) {
      const row = byKey.get(`${c.employeeId}|${c.date}`);
      const current = row ? (row.draft ? row.draftShiftId : row.shiftId) : null;
      if (current === c.shiftId) continue;
      changed += 1;
      const published = row?.shiftId ?? null;
      const draft = published !== c.shiftId;
      const data = { draft, draftShiftId: draft ? c.shiftId : null, updatedBy: actor.userId, updatedAt: new Date() };
      if (row) await tx.hrScheduleEntry.update({ where: { employeeId_date: { employeeId: c.employeeId, date: day(c.date) } }, data });
      else await tx.hrScheduleEntry.create({ data: { employeeId: c.employeeId, date: day(c.date), companyId: actor.companyId, shiftId: null, ...data } });
    }
    return changed;
  }

  async setShift(actor: Actor, b: ScheduleSetInput): Promise<ScheduleDraftDto> {
    await this.prisma.tx(async (tx) => {
      await this.assertCells(tx, actor.companyId, [b]);
      await this.writeDraft(tx, actor, [b]);
    });
    return this.draft(actor.companyId);
  }

  /** "Salin minggu lalu": the source week as HR sees it (draft included) onto the target week. */
  async copyWeek(actor: Actor, b: CopyWeekInput): Promise<ScheduleDraftDto> {
    await this.prisma.tx(
      async (tx) => {
        const src = await tx.hrScheduleEntry.findMany({ where: { companyId: actor.companyId, employeeId: { in: b.employeeIds }, date: { gte: day(b.fromMonday), lte: day(addDays(b.fromMonday, 6)) } } });
        const at = new Map(src.map((r) => [`${r.employeeId}|${ymd(r.date)}`, r.draft ? r.draftShiftId : r.shiftId]));
        const cells: Cell[] = [];
        for (const employeeId of b.employeeIds) for (let i = 0; i < 7; i += 1) cells.push({ employeeId, date: addDays(b.toMonday, i), shiftId: at.get(`${employeeId}|${addDays(b.fromMonday, i)}`) ?? null });
        await this.assertCells(tx, actor.companyId, cells);
        const n = await this.writeDraft(tx, actor, cells);
        await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'hr.schedule', after: { copyWeek: { from: b.fromMonday, to: b.toMonday }, employees: b.employeeIds.length, changed: n } });
      },
      { timeoutMs: 30_000 },
    );
    return this.draft(actor.companyId);
  }

  async publish(actor: Actor): Promise<ScheduleDraftDto> {
    await this.prisma.tx(async (tx) => {
      const n = await tx.$executeRaw(Prisma.sql`UPDATE "hr"."schedule_entries" SET shift_id = draft_shift_id, draft = false, draft_shift_id = NULL, updated_by = ${actor.userId}::uuid, updated_at = now() WHERE company_id = ${actor.companyId}::uuid AND draft`);
      if (!n) throw new DomainError('HR_SCHEDULE_NOTHING', 'Belum ada perubahan jadwal untuk diterbitkan.');
      const pubId = uuidv7();
      await tx.hrSchedulePublication.create({ data: { id: pubId, companyId: actor.companyId, publishedBy: actor.userId, changes: n } });
      await this.outbox.add(tx, hrEvent(actor, HrEvents.SchedulePublished, { aggregate: { type: 'HrSchedulePublication', id: pubId }, summary: { changes: n } }));
      await this.audit.record(tx, actor, { action: 'POST', entity: 'hr.schedule', after: { published: n } });
    });
    return this.draft(actor.companyId);
  }
}
