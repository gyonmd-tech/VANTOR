import { Injectable } from '@nestjs/common';
import { DomainError, Money, uuidv7, clock } from '@vantor/domain-kit';
import { Prisma } from '../../../generated/prisma/client.js';
import {
  RECEIPT_PHOTO_MAX_BYTES,
  type CashMoveDto,
  type CashMoveKind,
  type DenominationCount,
  type Paginated,
  type PaymentMethod,
  type PettyCategory,
  type PosContextDto,
  type PosSessionDto,
  type PosSessionSummaryDto,
  type ProviderMethod,
  type SessionStatus,
  type SessionTotals,
  type ZReportDto,
} from '@vantor/contracts';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { makeEvent } from '../../../platform/outbox/domain-event.js';
import { canAccessBranch, type Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { denominationTotal, drawerVariance, expectedDrawer, isBalanced, mergeLines, sessionJournalLines, type SessionFigures } from '../domain/pos.js';
import { PosEvents } from '../public/events.js';
import { PosScope, dateOnly, jakartaToday, toDate, type Db, type TerminalRow } from './support.js';
import { TerminalsService } from './terminals.service.js';

type SessionRow = Prisma.PosDrawerSessionGetPayload<object>;
const IMAGE = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/;

/** Everything a session moved, read back from its documents (the source for totals, X/Z and the journal). */
type Flows = SessionFigures & { totals: SessionTotals };

/** Terminal days, drawer sessions (POS-R01/R05/R13), cash moves (POS-R14), X/Z reports, session journal (ADR-026). */
@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly numbering: NumberingFacade,
    private readonly scope: PosScope,
    private readonly terminals: TerminalsService,
  ) {}

  // ── Register context ──
  async context(actor: Actor, terminalId?: string, token?: string): Promise<PosContextDto> {
    const t = await this.scope.device(this.prisma, actor, terminalId, token);
    await this.prisma.posTerminal.update({ where: { id: t.id }, data: { lastSeenAt: new Date() } });
    const term = (await this.terminals.dtos(this.prisma, actor, [await this.prisma.posTerminal.findUniqueOrThrow({ where: { id: t.id } })]))[0]!;
    const day = await this.prisma.posTerminalDay.findFirst({ where: { terminalId: t.id, status: 'OPEN' } });
    const mine = await this.prisma.posDrawerSession.findFirst({ where: { terminalId: t.id, cashierId: actor.userId, status: 'OPEN' } });
    const other = mine ? null : await this.prisma.posDrawerSession.findFirst({ where: { terminalId: t.id, status: 'OPEN' } });
    const otherName = other ? (await this.scope.names(this.prisma, actor.companyId, [other.cashierId])).get(other.cashierId) ?? '?' : null;
    const providers = await this.prisma.posPaymentProvider.findMany({ where: { companyId: actor.companyId, isActive: true }, orderBy: { code: 'asc' } });
    const policy = await this.scope.policy(this.prisma, actor.companyId);
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId }, select: { username: true, fullName: true } });
    return {
      terminal: term,
      day: day ? { id: day.id, businessDate: dateOnly(day.businessDate), status: day.status as 'OPEN' } : null,
      session: mine ? await this.dto(this.prisma, actor, mine) : null,
      otherSession: other ? { id: other.id, cashier: otherName! } : null,
      cashier: { id: actor.userId, fullName: me.fullName, username: me.username, canOverride: actor.permissions.has('pos.override.approve') },
      store: term.branch,
      providers: providers.map((p) => ({ id: p.id, code: p.code, name: p.name, method: p.method as ProviderMethod })),
      limits: this.scope.limits(policy),
      tax: await this.scope.tax(this.prisma, actor.companyId),
      weighed: this.scope.weighed(policy),
    };
  }

  // ── Terminal day ──
  openDay(actor: Actor, terminalId: string | undefined, token: string | undefined, clientId: string): Promise<PosContextDto> {
    return this.prisma
      .tx(async (tx) => {
        const t = await this.scope.device(tx, actor, terminalId, token);
        await this.openDayTx(tx, actor, t, clientId);
      })
      .then(() => this.context(actor, terminalId, token));
  }

  /** `off` = opened on the register without internet: its own id & business date (M7b). */
  async openDayTx(tx: Tx, actor: Actor, t: TerminalRow, clientId: string, off?: { at: Date; businessDate: string }): Promise<void> {
        const prior = await tx.posTerminalDay.findUnique({ where: { clientId } });
        if (prior) {
          if (prior.terminalId !== t.id) throw new DomainError('POS_CLIENT_ID_MISMATCH', 'clientId sudah dipakai untuk aksi lain');
          return;
        }
        const today = off?.businessDate ?? jakartaToday();
        const open = await tx.posTerminalDay.findFirst({ where: { terminalId: t.id, status: 'OPEN' } });
        if (open) {
          if (dateOnly(open.businessDate) === today) return;
          throw new DomainError('POS_DAY_PREVIOUS_OPEN', `Hari ${dateOnly(open.businessDate)} di terminal ini belum ditutup — tutup dulu (laporan Z)`);
        }
        if (await tx.posTerminalDay.findUnique({ where: { terminalId_businessDate: { terminalId: t.id, businessDate: toDate(today) } } })) throw new DomainError('POS_DAY_CLOSED_CONFLICT', 'Hari ini sudah ditutup di terminal ini');
        const id = off ? clientId : uuidv7();
        await tx.posTerminalDay.create({ data: { id, companyId: actor.companyId, clientId, terminalId: t.id, branchId: t.branchId, businessDate: toDate(today), status: 'OPEN', openedBy: actor.userId, offline: !!off, ...(off ? { openedAt: off.at } : {}) } });
        await this.audit.record(tx, actor, { action: 'OPEN_DAY', entity: 'pos.terminal_day', entityId: id, after: { terminal: t.code, date: today, offline: !!off } });
  }

  closeDay(actor: Actor, terminalId: string | undefined, token: string | undefined): Promise<ZReportDto> {
    return this.prisma.tx(async (tx) => {
      const t = await this.scope.device(tx, actor, terminalId, token);
      return this.closeDayTx(tx, actor, t);
    });
  }

  async closeDayTx(tx: Tx, actor: Actor, t: TerminalRow, off?: { at: Date; dayId: string }): Promise<ZReportDto> {
      const day = await tx.posTerminalDay.findFirst({ where: { terminalId: t.id, status: 'OPEN', ...(off ? { id: off.dayId } : {}) } });
      if (!day) throw new DomainError('POS_DAY_STATE_CONFLICT', 'Tidak ada hari yang terbuka di terminal ini');
      if (await tx.posDrawerSession.count({ where: { dayId: day.id, status: 'OPEN' } })) throw new DomainError('POS_DAY_STATE_CONFLICT', 'Masih ada sesi kasir yang berjalan — tutup semua sesi dulu');
      const z = await this.zReport(tx, actor, day.id);
      await tx.posTerminalDay.update({ where: { id: day.id }, data: { status: 'CLOSED', closedBy: actor.userId, closedAt: off?.at ?? clock.now(), zReport: z as unknown as Prisma.InputJsonValue } });
      await this.outbox.add(tx, makeEvent(actor, { type: PosEvents.TerminalDayClosed, branchId: t.branchId, aggregate: { type: 'TerminalDay', id: day.id, documentNo: `${t.code}/${dateOnly(day.businessDate)}` }, summary: { sales: z.totals.sales, total: z.totals.salesTotal }, payload: { terminalId: t.id, dayId: day.id, date: dateOnly(day.businessDate), branchId: t.branchId } }));
      await this.audit.record(tx, actor, { action: 'CLOSE_DAY', entity: 'pos.terminal_day', entityId: day.id, after: { terminal: t.code, sales: z.totals.salesTotal } });
      return { ...z, closedAt: (off?.at ?? clock.now()).toISOString(), closedBy: (await this.scope.names(tx, actor.companyId, [actor.userId])).get(actor.userId) ?? null };
  }

  async zReport(db: Db, actor: Actor, dayId: string): Promise<ZReportDto> {
    const day = await db.posTerminalDay.findFirst({ where: { id: dayId, companyId: actor.companyId } });
    if (!day) throw new DomainError('POS_DAY_NOT_FOUND', 'Hari terminal tidak ditemukan');
    if (!canAccessBranch(actor, day.branchId)) throw new DomainError('POS_BRANCH_FORBIDDEN', 'Anda tidak punya akses ke toko ini');
    const t = await db.posTerminal.findUniqueOrThrow({ where: { id: day.terminalId } });
    const sessions = await db.posDrawerSession.findMany({ where: { dayId }, orderBy: { openedAt: 'asc' } });
    const names = await this.scope.names(db, actor.companyId, [...sessions.map((s) => s.cashierId), day.closedBy]);
    const flows = await Promise.all(sessions.map((s) => this.flows(db, s)));
    const b = (await this.scope.org.branchContacts(db, actor.companyId, [day.branchId])).get(day.branchId);
    return {
      terminal: { code: t.code, name: t.name },
      branch: { id: day.branchId, code: b?.code ?? '?', name: b?.name ?? '?' },
      businessDate: dateOnly(day.businessDate),
      sessions: sessions.map((s, i) => ({ docNo: s.docNo, cashier: names.get(s.cashierId) ?? '?', status: s.status as SessionStatus, expectedCash: s.expectedCash?.toFixed(2) ?? this.expected(s, flows[i]!), countedCash: s.countedCash?.toFixed(2) ?? null, variance: s.variance?.toFixed(2) ?? null })),
      totals: sumTotals(flows.map((f) => f.totals)),
      closedAt: day.closedAt?.toISOString() ?? null,
      closedBy: day.closedBy ? names.get(day.closedBy) ?? null : null,
    };
  }

  // ── Drawer session ──
  openSession(actor: Actor, terminalId: string | undefined, token: string | undefined, dto: { clientId: string; count: DenominationCount }): Promise<PosContextDto> {
    return this.prisma
      .tx(async (tx) => {
        const t = await this.scope.device(tx, actor, terminalId, token);
        await this.openSessionTx(tx, actor, t, dto);
      })
      .then(() => this.context(actor, terminalId, token));
  }

  /** `off` = opened offline: on the given day, with its own id; a cashier clash is reported, not refused (M7b). */
  async openSessionTx(tx: Tx, actor: Actor, t: TerminalRow, dto: { clientId: string; count: DenominationCount }, off?: { at: Date; dayId: string; onClash: (other: { id: string; docNo: string; terminalId: string }) => Promise<void> }): Promise<void> {
        const prior = await tx.posDrawerSession.findUnique({ where: { clientId: dto.clientId } });
        if (prior) {
          if (prior.terminalId !== t.id || prior.cashierId !== actor.userId) throw new DomainError('POS_CLIENT_ID_MISMATCH', 'clientId sudah dipakai untuk aksi lain');
          return;
        }
        const day = await tx.posTerminalDay.findFirst({ where: { terminalId: t.id, status: 'OPEN', ...(off ? { id: off.dayId } : {}) } });
        if (!day) throw new DomainError('POS_DAY_STATE_CONFLICT', 'Buka hari terminal dulu');
        if (!off && dateOnly(day.businessDate) !== jakartaToday()) throw new DomainError('POS_DAY_PREVIOUS_OPEN', `Hari ${dateOnly(day.businessDate)} belum ditutup — tutup dulu (laporan Z)`);
        if (await tx.posDrawerSession.findFirst({ where: { terminalId: t.id, status: 'OPEN' } })) throw new DomainError('POS_SESSION_TERMINAL_CONFLICT', 'Masih ada sesi kasir lain di terminal ini — kasir itu harus menutup sesinya (serah-terima)');
        const elsewhere = await tx.posDrawerSession.findFirst({ where: { cashierId: actor.userId, status: 'OPEN' } });
        if (elsewhere && !off) throw new DomainError('POS_SESSION_CASHIER_CONFLICT', 'Anda masih punya sesi terbuka di terminal lain');
        if (elsewhere && off) await off.onClash({ id: elsewhere.id, docNo: elsewhere.docNo, terminalId: elsewhere.terminalId });
        const float = denominationTotal(dto.count);
        const date = dateOnly(day.businessDate);
        await this.scope.accounting.assertPeriodOpen(tx, actor.companyId, date);
        const id = off ? dto.clientId : uuidv7();
        const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'SHF', branchId: t.branchId, date: day.businessDate });
        await tx.posDrawerSession.create({ data: { id, companyId: actor.companyId, clientId: dto.clientId, docNo, terminalId: t.id, dayId: day.id, branchId: t.branchId, cashierId: actor.userId, status: 'OPEN', openingFloat: float, openingCount: dto.count, offline: !!off, ...(off ? { openedAt: off.at } : {}) } });
        // ADR-026 §4: the float leaves the store safe for the drawer.
        if (Money.of(float).greaterThan(0)) {
          const safe = await this.scope.accounting.storeSafeAccount(tx, actor.companyId, t.branchId);
          await this.scope.accounting.postDocument(
            tx,
            actor.companyId,
            {
              date,
              sourceType: 'POS_SESSION',
              sourceId: id,
              sourceNo: docNo,
              description: `Modal laci ${docNo} — ${t.code}`,
              lines: [
                { key: 'DRAWER_CASH', branchId: t.branchId, debit: float, credit: '0.00' },
                { accountId: safe.accountId, branchId: t.branchId, debit: '0.00', credit: float },
              ],
            },
            actor.userId,
          );
        }
        await this.audit.record(tx, actor, { action: 'OPEN_SESSION', entity: 'pos.session', entityId: id, after: { docNo, terminal: t.code, float, offline: !!off } });
  }

  /** The cashier counts the drawer (POS-R05); the summary journal is posted (ADR-026). Handover = close + the next cashier opens. */
  closeSession(actor: Actor, terminalId: string | undefined, token: string | undefined, dto: { count: DenominationCount; note: string | null }): Promise<PosSessionDto> {
    return this.prisma.tx(
      async (tx) => {
        const t = await this.scope.device(tx, actor, terminalId, token);
        const s = await this.lockOpen(tx, actor, t);
        return this.closeTx(tx, actor, t, s, dto, false);
      },
      { timeoutMs: 60_000 },
    );
  }

  /**
   * The store head closes a session the cashier could not (register PC broke, cashier left): the
   * drawer is counted the same way, a note is required, and the session must be verified.
   */
  forceClose(actor: Actor, id: string, dto: { count: DenominationCount; note: string | null }): Promise<PosSessionDto> {
    return this.prisma.tx(
      async (tx) => {
        const s = await this.own(tx, actor, id);
        if (s.status !== 'OPEN') throw new DomainError('POS_SESSION_STATE_CONFLICT', 'Sesi ini sudah ditutup');
        if (!dto.note || dto.note.trim().length < 3) throw new DomainError('POS_FORCE_CLOSE_NOTE_REQUIRED', 'Tulis alasan menutup sesi kasir lain');
        await tx.$queryRaw`SELECT id FROM pos.drawer_sessions WHERE id = ${s.id}::uuid FOR UPDATE`;
        const t = await tx.posTerminal.findUniqueOrThrow({ where: { id: s.terminalId } });
        return this.closeTx(tx, actor, t, s, { count: dto.count, note: `Ditutup Kepala Toko: ${dto.note}`.slice(0, 300) }, true);
      },
      { timeoutMs: 60_000 },
    );
  }

  async closeTx(tx: Tx, actor: Actor, t: TerminalRow, s: SessionRow, dto: { count: DenominationCount; note: string | null }, forced: boolean, at?: Date): Promise<PosSessionDto> {
    const counted = denominationTotal(dto.count);
    const f = await this.flows(tx, s);
    const expected = this.expected(s, f);
    const policy = await this.scope.policy(tx, actor.companyId);
    const v = drawerVariance(counted, expected, policy.drawerVarianceMax, dto.note);
    const day = await tx.posTerminalDay.findUniqueOrThrow({ where: { id: s.dayId } });
    const date = dateOnly(day.businessDate);
    await this.scope.accounting.assertPeriodOpen(tx, actor.companyId, date);
    const safe = await this.scope.accounting.storeSafeAccount(tx, actor.companyId, t.branchId);
    const lines = mergeLines(sessionJournalLines({ ...f, variance: v.variance, counted }, t.branchId, safe.accountId));
    if (!isBalanced(lines)) throw new Error(`POS session ${s.docNo}: summary journal does not balance`);
    const j = lines.length ? await this.scope.accounting.postDocument(tx, actor.companyId, { date, sourceType: 'POS_SESSION', sourceId: s.id, sourceNo: s.docNo, description: `Ringkasan sesi ${s.docNo} — ${t.code}`, lines }, actor.userId) : null;
    await tx.posDrawerSession.update({
      where: { id: s.id },
      data: { status: 'CLOSED', closedAt: at ?? clock.now(), closingCount: dto.count, countedCash: counted, expectedCash: expected, variance: v.variance, varianceNote: dto.note, needsVerify: v.needsVerify || forced, summary: f.totals as unknown as Prisma.InputJsonValue, journalId: j?.id ?? null, version: { increment: 1 } },
    });
    await this.outbox.add(tx, makeEvent(actor, { type: PosEvents.SessionClosed, branchId: t.branchId, aggregate: { type: 'DrawerSession', id: s.id, documentNo: s.docNo }, summary: { sales: f.totals.sales, total: f.totals.salesTotal, variance: v.variance }, payload: { sessionId: s.id, terminalId: t.id, branchId: t.branchId, date } }));
    await this.audit.record(tx, actor, { action: forced ? 'FORCE_CLOSE_SESSION' : 'CLOSE_SESSION', entity: 'pos.session', entityId: s.id, after: { docNo: s.docNo, expected, counted, variance: v.variance, note: dto.note } });
    return this.dto(tx, actor, await tx.posDrawerSession.findUniqueOrThrow({ where: { id: s.id } }));
  }

  /** POS-R05: the store head confirms a variance above the limit. */
  verify(actor: Actor, id: string, note: string | null): Promise<PosSessionDto> {
    return this.prisma.tx(async (tx) => {
      const s = await this.own(tx, actor, id);
      if (s.status !== 'CLOSED') throw new DomainError('POS_SESSION_STATE_CONFLICT', 'Hanya sesi yang sudah ditutup yang bisa diverifikasi');
      await tx.posDrawerSession.update({ where: { id }, data: { status: 'VERIFIED', verifiedBy: actor.userId, verifiedAt: clock.now(), varianceNote: note ? `${s.varianceNote ?? ''}${s.varianceNote ? ' · ' : ''}Verifikasi: ${note}`.slice(0, 300) : s.varianceNote, version: { increment: 1 } } });
      await this.audit.record(tx, actor, { action: 'VERIFY_SESSION', entity: 'pos.session', entityId: id, after: { docNo: s.docNo, variance: s.variance?.toFixed(2), note } });
      return this.dto(tx, actor, await tx.posDrawerSession.findUniqueOrThrow({ where: { id } }));
    });
  }

  // ── Cash moves (POS-R14) ──
  cashMove(actor: Actor, terminalId: string | undefined, token: string | undefined, dto: { clientId: string; kind: CashMoveKind; amount: string; category: PettyCategory | null; notes: string | null; photo: string | null; overrideToken: string | null }): Promise<{ move: CashMoveDto; session: PosSessionDto }> {
    return this.prisma.tx(async (tx) => {
      const t = await this.scope.device(tx, actor, terminalId, token);
      const prior = await tx.posCashMovement.findUnique({ where: { clientId: dto.clientId } });
      const s = prior ? await tx.posDrawerSession.findUniqueOrThrow({ where: { id: prior.sessionId } }) : await this.lockOpen(tx, actor, t);
      return this.cashMoveTx(tx, actor, t, s, dto);
    });
  }

  /** `off` = recorded offline: the register already moved the money, so no drawer check (M7b). */
  async cashMoveTx(tx: Tx, actor: Actor, t: TerminalRow, s: SessionRow, dto: { clientId: string; kind: CashMoveKind; amount: string; category: PettyCategory | null; notes: string | null; photo: string | null; overrideToken: string | null }, off?: { at: Date; packId: string }): Promise<{ move: CashMoveDto; session: PosSessionDto }> {
      const prior = await tx.posCashMovement.findUnique({ where: { clientId: dto.clientId } });
      if (prior) {
        if (prior.terminalId !== t.id || prior.createdBy !== actor.userId) throw new DomainError('POS_CLIENT_ID_MISMATCH', 'clientId sudah dipakai untuk aksi lain');
        return { move: (await this.moveDtos(tx, actor, [prior]))[0]!, session: await this.dto(tx, actor, s) };
      }
      const amount = Money.of(dto.amount).round();
      const id = uuidv7();
      let overrideId: string | null = null;
      if (dto.kind !== 'FLOAT_IN') {
        overrideId = (await this.scope.consumeOverride(tx, actor, t.id, dto.overrideToken, dto.kind === 'DROP' ? 'CASH_DROP' : 'PETTY_CASH', id)).id;
        const cash = Money.of(this.expected(s, await this.flows(tx, s)));
        if (!off && amount.greaterThan(cash)) throw new DomainError('POS_DRAWER_INSUFFICIENT', `Uang di laci seharusnya ${cash.format()} — tidak cukup`);
      }
      let attachmentId: string | null = null;
      if (dto.photo) {
        const m = IMAGE.exec(dto.photo);
        const data = m ? Buffer.from(m[2]!, 'base64') : null;
        if (!m || !data || data.length === 0 || data.length > RECEIPT_PHOTO_MAX_BYTES || !magicOk(m[1]!, data)) throw new DomainError('POS_IMAGE_INVALID', 'Foto bukti tidak valid atau terlalu besar');
        attachmentId = uuidv7();
        await tx.posAttachment.create({ data: { id: attachmentId, companyId: actor.companyId, branchId: t.branchId, kind: 'RECEIPT', mime: m[1]!, size: data.length, data: new Uint8Array(data), createdBy: actor.userId } });
      }
      const row = await tx.posCashMovement.create({ data: { id, companyId: actor.companyId, clientId: dto.clientId, sessionId: s.id, terminalId: t.id, branchId: t.branchId, kind: dto.kind, category: dto.kind === 'PETTY' ? dto.category : null, amount: amount.toString(), notes: dto.notes, attachmentId, overrideId, createdBy: actor.userId, offline: !!off, packId: off?.packId ?? null, ...(off ? { occurredAt: off.at } : {}) } });
      await this.audit.record(tx, actor, { action: 'CASH_MOVE', entity: 'pos.session', entityId: s.id, after: { docNo: s.docNo, kind: dto.kind, amount: amount.toString(), category: dto.category } });
      return { move: (await this.moveDtos(tx, actor, [row]))[0]!, session: await this.dto(tx, actor, s) };
  }

  async moves(actor: Actor, sessionId: string): Promise<CashMoveDto[]> {
    await this.own(this.prisma, actor, sessionId, true);
    return this.moveDtos(this.prisma, actor, await this.prisma.posCashMovement.findMany({ where: { sessionId }, orderBy: { createdAt: 'asc' } }));
  }

  private async moveDtos(db: Db, actor: Actor, rows: Prisma.PosCashMovementGetPayload<object>[]): Promise<CashMoveDto[]> {
    const overrides = await db.posOverride.findMany({ where: { id: { in: rows.map((r) => r.overrideId).filter((x): x is string => !!x) } }, select: { id: true, approverId: true } });
    const names = await this.scope.names(db, actor.companyId, [...rows.map((r) => r.createdBy), ...overrides.map((o) => o.approverId)]);
    return rows.map((r) => {
      const o = overrides.find((x) => x.id === r.overrideId);
      return { id: r.id, kind: r.kind as CashMoveKind, category: r.category as PettyCategory | null, amount: r.amount.toFixed(2), notes: r.notes, hasPhoto: !!r.attachmentId, approver: o ? names.get(o.approverId) ?? null : null, createdBy: names.get(r.createdBy) ?? '?', createdAt: r.createdAt.toISOString() };
    });
  }

  async attachment(actor: Actor, moveId: string): Promise<{ mime: string; data: Uint8Array }> {
    const m = await this.prisma.posCashMovement.findFirst({ where: { id: moveId, companyId: actor.companyId } });
    if (!m?.attachmentId || !canAccessBranch(actor, m.branchId)) throw new DomainError('POS_ATTACHMENT_NOT_FOUND', 'Foto tidak ditemukan');
    const a = await this.prisma.posAttachment.findUniqueOrThrow({ where: { id: m.attachmentId } });
    return { mime: a.mime, data: a.data };
  }

  // ── Queries ──
  async list(actor: Actor, q: { branchId?: string; status?: string; from?: string; to?: string; page: number; pageSize: number }): Promise<Paginated<PosSessionSummaryDto>> {
    const branches = await this.scope.storeBranchIds(this.prisma, actor, q.branchId);
    const where: Prisma.PosDrawerSessionWhereInput = {
      companyId: actor.companyId,
      branchId: { in: branches },
      ...(q.status === 'TO_VERIFY' ? { status: 'CLOSED', needsVerify: true } : q.status ? { status: q.status } : {}),
      ...(q.from || q.to ? { openedAt: { ...(q.from ? { gte: new Date(Date.parse(`${q.from}T00:00:00+07:00`)) } : {}), ...(q.to ? { lt: new Date(Date.parse(`${q.to}T00:00:00+07:00`) + 86_400_000) } : {}) } } : {}),
    };
    const total = await this.prisma.posDrawerSession.count({ where });
    const rows = await this.prisma.posDrawerSession.findMany({ where, orderBy: { openedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize });
    const data = await Promise.all(rows.map(async (r) => {
      const d = await this.dto(this.prisma, actor, r);
      return { id: d.id, docNo: d.docNo, status: d.status, terminal: d.terminal, branch: d.branch, cashier: d.cashier, businessDate: d.businessDate, openedAt: d.openedAt, closedAt: d.closedAt, expectedCash: d.expectedCash, countedCash: d.countedCash, variance: d.variance, needsVerify: d.needsVerify, salesTotal: d.totals.salesTotal, sales: d.totals.sales };
    }));
    return { data, meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  async get(actor: Actor, id: string): Promise<PosSessionDto> {
    return this.dto(this.prisma, actor, await this.own(this.prisma, actor, id, true));
  }

  /** X report (any time, closes nothing) = the session with its live totals. */
  async xReport(actor: Actor, terminalId: string | undefined, token: string | undefined): Promise<PosSessionDto> {
    const t = await this.scope.device(this.prisma, actor, terminalId, token);
    const s = await this.prisma.posDrawerSession.findFirst({ where: { terminalId: t.id, cashierId: actor.userId, status: 'OPEN' } });
    if (!s) throw new DomainError('POS_SESSION_STATE_CONFLICT', 'Tidak ada sesi yang berjalan');
    return this.dto(this.prisma, actor, s);
  }

  async dayReport(actor: Actor, dayId: string): Promise<ZReportDto> {
    return this.zReport(this.prisma, actor, dayId);
  }

  /** The cashier's own open session on this terminal, locked. */
  async lockOpen(tx: Tx, actor: Actor, t: TerminalRow): Promise<SessionRow> {
    const s = await tx.posDrawerSession.findFirst({ where: { terminalId: t.id, cashierId: actor.userId, status: 'OPEN' } });
    if (!s) throw new DomainError('POS_SESSION_REQUIRED', 'Buka sesi kasir dulu');
    await tx.$queryRaw`SELECT id FROM pos.drawer_sessions WHERE id = ${s.id}::uuid FOR UPDATE`;
    const day = await tx.posTerminalDay.findUniqueOrThrow({ where: { id: s.dayId } });
    if (day.status !== 'OPEN') throw new DomainError('POS_DAY_STATE_CONFLICT', 'Hari terminal sudah ditutup');
    return s;
  }

  private async own(db: Db, actor: Actor, id: string, readOnly = false): Promise<SessionRow> {
    const s = await db.posDrawerSession.findFirst({ where: { id, companyId: actor.companyId } });
    if (!s) throw new DomainError('POS_SESSION_NOT_FOUND', 'Sesi tidak ditemukan');
    if (!canAccessBranch(actor, s.branchId)) throw new DomainError('POS_BRANCH_FORBIDDEN', 'Anda tidak punya akses ke toko ini');
    if (!readOnly && !actor.permissions.has('pos.cash.manage')) throw new DomainError('POS_SESSION_FORBIDDEN', 'Hanya Kepala Toko yang bisa memverifikasi');
    return s;
  }

  expected(s: SessionRow, f: Flows): string {
    return expectedDrawer({ openingFloat: s.openingFloat.toFixed(2), cashNet: f.cashNet, cashRefunds: f.refundCash, drops: f.drops, petty: Money.sum(f.petty.map((p) => Money.of(p.amount))).toString(), floatIn: f.floatIn });
  }

  async dto(db: Db, actor: Actor, s: SessionRow): Promise<PosSessionDto> {
    const t = await db.posTerminal.findUniqueOrThrow({ where: { id: s.terminalId } });
    const day = await db.posTerminalDay.findUniqueOrThrow({ where: { id: s.dayId } });
    const names = await this.scope.names(db, actor.companyId, [s.cashierId, s.verifiedBy]);
    const b = (await this.scope.org.branchContacts(db, actor.companyId, [s.branchId])).get(s.branchId);
    const f = s.status === 'OPEN' || !s.summary ? await this.flows(db, s) : null;
    const totals = f ? f.totals : (s.summary as unknown as SessionTotals);
    const j = s.journalId ? await db.journalEntry.findUnique({ where: { id: s.journalId }, select: { id: true, entryNo: true } }) : null;
    return {
      id: s.id,
      docNo: s.docNo,
      status: s.status as SessionStatus,
      terminal: { id: t.id, code: t.code, name: t.name },
      branch: { id: s.branchId, code: b?.code ?? '?', name: b?.name ?? '?' },
      cashier: { id: s.cashierId, fullName: names.get(s.cashierId) ?? '?' },
      businessDate: dateOnly(day.businessDate),
      openedAt: s.openedAt.toISOString(),
      closedAt: s.closedAt?.toISOString() ?? null,
      openingFloat: s.openingFloat.toFixed(2),
      openingCount: (s.openingCount as DenominationCount | null) ?? null,
      closingCount: (s.closingCount as DenominationCount | null) ?? null,
      countedCash: s.countedCash?.toFixed(2) ?? null,
      expectedCash: s.expectedCash?.toFixed(2) ?? this.expected(s, f!),
      variance: s.variance?.toFixed(2) ?? null,
      varianceNote: s.varianceNote,
      needsVerify: s.needsVerify,
      verifiedBy: s.verifiedBy ? names.get(s.verifiedBy) ?? null : null,
      verifiedAt: s.verifiedAt?.toISOString() ?? null,
      journal: j,
      totals,
    };
  }

  /** Read a session's documents into the figures the drawer, the X/Z reports and the journal need. */
  async flows(db: Db, s: SessionRow): Promise<Flows> {
    const sales = await db.posSale.findMany({ where: { sessionId: s.id }, select: { customerId: true, subtotal: true, vatAmount: true, total: true, discountAmount: true, changeAmount: true, creditAmount: true, costAmount: true, payments: { select: { method: true, providerId: true, amount: true } } } });
    const returns = await db.posReturn.findMany({ where: { sessionId: s.id }, select: { customerId: true, subtotal: true, vatAmount: true, total: true, refundMethod: true, refundProviderId: true, refundAmount: true, costAmount: true } });
    const moves = await db.posCashMovement.findMany({ where: { sessionId: s.id }, select: { kind: true, category: true, amount: true } });
    const providers = new Map((await db.posPaymentProvider.findMany({ where: { companyId: s.companyId }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    const overrides = await db.posOverride.count({ where: { terminalId: s.terminalId, cashierId: s.cashierId, createdAt: { gte: s.openedAt, ...(s.closedAt ? { lte: s.closedAt } : {}) } } });

    const sum = (xs: (Prisma.Decimal | string)[]) => Money.sum(xs.map((x) => Money.of(x.toString()))).round();
    const pays = sales.flatMap((x) => x.payments);
    const by = (m: string) => pays.filter((p) => p.method === m);
    const cashTendered = sum(by('CASH').map((p) => p.amount));
    const change = sum(sales.map((x) => x.changeAmount));
    const card = sum(pays.filter((p) => !!p.providerId).map((p) => p.amount));
    const voucherUsed = sum(by('VOUCHER').map((p) => p.amount));
    const exchangeIn = sum(by('EXCHANGE').map((p) => p.amount));
    const credit = groupBy(sales.filter((x) => x.customerId && Money.of(x.creditAmount.toString()).greaterThan(0)).map((x) => ({ k: x.customerId!, v: x.creditAmount.toString() })));
    const r = (m: string) => returns.filter((x) => x.refundMethod === m);
    const refundCash = sum([...r('CASH'), ...r('EXCHANGE')].map((x) => x.refundAmount));
    const refundCard = sum(r('ORIGINAL').map((x) => x.refundAmount));
    const voucherIssued = sum(r('VOUCHER').map((x) => x.refundAmount));
    const exchangeOut = sum(r('EXCHANGE').map((x) => Money.of(x.total.toString()).minus(x.refundAmount.toString()).toString()));
    const creditNotes = groupBy(r('CREDIT_NOTE').filter((x) => x.customerId).map((x) => ({ k: x.customerId!, v: x.refundAmount.toString() })));
    const drops = sum(moves.filter((m) => m.kind === 'DROP').map((m) => m.amount));
    const floatIn = sum(moves.filter((m) => m.kind === 'FLOAT_IN').map((m) => m.amount));
    const petty = moves.filter((m) => m.kind === 'PETTY').map((m) => ({ category: (m.category ?? 'OTHER') as PettyCategory, amount: m.amount.toFixed(2) }));

    const byMethod = new Map<string, { method: PaymentMethod; provider: string | null; amount: Money }>();
    for (const p of pays) {
      const k = `${p.method}|${p.providerId ?? ''}`;
      const cur = byMethod.get(k) ?? { method: p.method as PaymentMethod, provider: p.providerId ? providers.get(p.providerId) ?? '?' : null, amount: Money.zero() };
      cur.amount = cur.amount.plus(p.amount.toString());
      byMethod.set(k, cur);
    }
    const totals: SessionTotals = {
      sales: sales.length,
      salesTotal: sum(sales.map((x) => x.total)).toString(),
      returns: returns.length,
      returnsTotal: sum(returns.map((x) => x.total)).toString(),
      byMethod: [...byMethod.values()].map((x) => ({ method: x.method, provider: x.provider, amount: x.amount.round().toString() })).sort((a, b) => a.method.localeCompare(b.method)),
      creditTotal: sum(sales.map((x) => x.creditAmount)).toString(),
      discountTotal: sum(sales.map((x) => x.discountAmount)).toString(),
      cashIn: cashTendered.toString(),
      change: change.toString(),
      cashRefunds: refundCash.toString(),
      drops: drops.toString(),
      petty: sum(petty.map((p) => p.amount)).toString(),
      floatIn: floatIn.toString(),
      vouchersIssued: voucherIssued.toString(),
      overrides,
    };
    return {
      retailSubtotal: sum(sales.filter((x) => !x.customerId).map((x) => x.subtotal)).toString(),
      wholesaleSubtotal: sum(sales.filter((x) => !!x.customerId).map((x) => x.subtotal)).toString(),
      salesVat: sum(sales.map((x) => x.vatAmount)).toString(),
      cashNet: cashTendered.minus(change).toString(),
      card: card.toString(),
      voucherUsed: voucherUsed.toString(),
      exchangeIn: exchangeIn.toString(),
      credit,
      returnSubtotal: sum(returns.map((x) => x.subtotal)).toString(),
      returnVat: sum(returns.map((x) => x.vatAmount)).toString(),
      refundCash: refundCash.toString(),
      refundCard: refundCard.toString(),
      voucherIssued: voucherIssued.toString(),
      exchangeOut: exchangeOut.toString(),
      creditNotes,
      salesCost: sum(sales.map((x) => x.costAmount)).toString(),
      returnCost: sum(returns.map((x) => x.costAmount)).toString(),
      drops: drops.toString(),
      petty,
      floatIn: floatIn.toString(),
      variance: '0.00',
      counted: '0.00',
      totals,
    };
  }
}

function groupBy(rows: { k: string; v: string }[]): { customerId: string; amount: string }[] {
  const m = new Map<string, Money>();
  for (const r of rows) m.set(r.k, (m.get(r.k) ?? Money.zero()).plus(r.v));
  return [...m.entries()].map(([customerId, v]) => ({ customerId, amount: v.round().toString() }));
}

function sumTotals(list: SessionTotals[]): SessionTotals {
  const s = (f: (t: SessionTotals) => string) => Money.sum(list.map((t) => Money.of(f(t)))).round().toString();
  const byMethod = new Map<string, { method: PaymentMethod; provider: string | null; amount: Money }>();
  for (const t of list)
    for (const m of t.byMethod) {
      const k = `${m.method}|${m.provider ?? ''}`;
      const cur = byMethod.get(k) ?? { method: m.method, provider: m.provider, amount: Money.zero() };
      cur.amount = cur.amount.plus(m.amount);
      byMethod.set(k, cur);
    }
  return {
    sales: list.reduce((a, t) => a + t.sales, 0),
    salesTotal: s((t) => t.salesTotal),
    returns: list.reduce((a, t) => a + t.returns, 0),
    returnsTotal: s((t) => t.returnsTotal),
    byMethod: [...byMethod.values()].map((x) => ({ method: x.method, provider: x.provider, amount: x.amount.round().toString() })),
    creditTotal: s((t) => t.creditTotal),
    discountTotal: s((t) => t.discountTotal),
    cashIn: s((t) => t.cashIn),
    change: s((t) => t.change),
    cashRefunds: s((t) => t.cashRefunds),
    drops: s((t) => t.drops),
    petty: s((t) => t.petty),
    floatIn: s((t) => t.floatIn),
    vouchersIssued: s((t) => t.vouchersIssued),
    overrides: list.reduce((a, t) => a + t.overrides, 0),
  };
}

/** The declared image type must match the file's first bytes. */
export function magicOk(mime: string, b: Buffer): boolean {
  if (mime === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8;
  if (mime === 'image/png') return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  if (mime === 'image/webp') return b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP';
  return false;
}
