import { Injectable, Logger } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { DomainError, Money, uuidv7 } from '@vantor/domain-kit';
import {
  parseRangeDocNo,
  signedApprovalText,
  signedEventText,
  syncEventSchema,
  type OverrideKind,
  type SyncBatchDto,
  type SyncEvent,
  type SyncIssueKind,
  type SyncResultDto,
} from '@vantor/contracts';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { canAccessBranch, type Actor } from '../../../platform/auth/actor.js';
import { discountAuthority, lineAmount, receiptTotals } from '../domain/pos.js';
import { PosScope, sha256, type TerminalRow } from './support.js';
import { PosOfflineService } from './offline.service.js';
import { SessionsService } from './sessions.service.js';
import { PosSalesService, type OfflineSale } from './sales.service.js';
import { PosReturnsService } from './returns.service.js';
import { PosControlsService } from './controls.service.js';

type Envelope = { payload: string; actorId: string; occurredAt: string; packId: string; signature: string; approval: { approverId: string; kind: OverrideKind; value: string | null; signature: string } | null };
type Pack = { id: string; snapshotHash: string; createdAt: Date; expiresAt: Date; keys: Record<string, { key: string; pinSetAt: string | null }> };
type Ctx = { requestId: string; ip: string | null };
type IssueIn = { kind: SyncIssueKind; entityType?: string; entityId?: string | null; docNo?: string | null; terminalValue?: string | null; serverValue?: string | null; detail?: Record<string, unknown> };

/** Waiting on an earlier event of the same terminal (its parent is not there yet): send again later. */
class Retry extends Error {}

/**
 * M7b sync (ADR-028 §4–5, §7): events recorded on the register offline arrive in order, each signed
 * with the key of the person who did it (opened with their PIN on the device). Accepted events run
 * through the same write code as online; mismatches become "Perlu dicek" items, never undo (POS-R18).
 */
@Injectable()
export class PosSyncService {
  private readonly log = new Logger(PosSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: PosScope,
    private readonly offline: PosOfflineService,
    private readonly sessions: SessionsService,
    private readonly sales: PosSalesService,
    private readonly returns: PosReturnsService,
    private readonly controls: PosControlsService,
  ) {}

  async sync(terminalId: string | undefined, token: string | undefined, batch: { events: Envelope[]; queued: number }, ctx: Ctx): Promise<SyncBatchDto> {
    const t = await this.offline.terminal(this.prisma, terminalId, token);
    const results: SyncResultDto[] = [];
    let blocked = false;
    for (const e of batch.events) {
      const clientId = clientIdOf(e.payload);
      if (blocked) {
        results.push({ clientId, status: 'RETRY', issues: [], message: 'Menunggu kiriman sebelumnya' });
        continue;
      }
      const r = await this.one(t, e, clientId, ctx);
      results.push(r);
      // Order matters (day → session → receipts → close): stop at the first event that must wait.
      if (r.status === 'RETRY') blocked = true;
    }
    const done = results.filter((r) => r.status !== 'RETRY').length;
    await this.prisma.posTerminal.update({ where: { id: t.id }, data: { lastSyncAt: new Date(), lastSeenAt: new Date(), queueReported: Math.max(0, batch.queued - done) } });
    return { results };
  }

  private async one(t: TerminalRow, e: Envelope, clientId: string, ctx: Ctx): Promise<SyncResultDto> {
    let event: SyncEvent;
    try {
      event = syncEventSchema.parse(JSON.parse(e.payload));
    } catch {
      return this.reject(t, null, clientId, 'Isi kiriman tidak valid', { payload: e.payload.slice(0, 2000) });
    }
    const packRow = await this.prisma.posOfflinePack.findFirst({ where: { id: e.packId, terminalId: t.id } });
    if (!packRow) return this.reject(t, null, clientId, 'Paket offline tidak dikenal untuk terminal ini', { type: event.type });
    const pack: Pack = { ...packRow, keys: packRow.keys as Pack['keys'] };
    // ADR-028 §7: only the person who typed their PIN on the device could have signed this.
    if (!this.signedBy(pack, e.actorId, signedEventText(e), e.signature)) return this.reject(t, null, clientId, 'Tanda tangan kiriman tidak sah', { type: event.type, actorId: e.actorId });
    const actor = await this.scope.users.actorOf(this.prisma, t.companyId, e.actorId, ctx);
    if (!actor || !canAccessBranch(actor, t.branchId) || !actor.permissions.has('pos.sale.create')) return this.reject(t, e.actorId, clientId, 'Pengguna tidak lagi berhak memakai kasir toko ini', { type: event.type });
    const at = new Date(e.occurredAt);
    try {
      const out = await this.prisma.tx(
        async (tx) => {
          const issues: SyncIssueKind[] = [];
          const issue = async (i: IssueIn) => {
            issues.push(i.kind);
            await this.issue(tx, t, actor.userId, clientId, i);
          };
          // POS-R19: events after the pack expired are kept, and reported.
          if (at.getTime() > pack.expiresAt.getTime() + 5 * 60_000) await issue({ kind: 'PACK_EXPIRED', terminalValue: e.occurredAt, serverValue: pack.expiresAt.toISOString() });
          const status = await this.apply(tx, t, actor, pack, e, event, at, issue);
          return { status, issues };
        },
        { timeoutMs: 60_000 },
      );
      return { clientId, status: out.status, issues: out.issues, message: null };
    } catch (err) {
      if (err instanceof Retry) return { clientId, status: 'RETRY', issues: [], message: err.message };
      if (err instanceof DomainError) return this.reject(t, actor.userId, clientId, err.message, { type: event.type, code: err.code, event: redact(event) });
      this.log.warn(`sync ${t.code} ${event.type} ${clientId}: ${err instanceof Error ? err.message : String(err)}`);
      return { clientId, status: 'RETRY', issues: [], message: 'Server sibuk — dicoba lagi' };
    }
  }

  private async apply(tx: Tx, t: TerminalRow, actor: Actor, pack: Pack, e: Envelope, ev: SyncEvent, at: Date, issue: (i: IssueIn) => Promise<void>): Promise<'OK' | 'DUPLICATE'> {
    const approval = (kind: OverrideKind) => this.approval(tx, t, actor, pack, e, ev.clientId, kind, issue);
    switch (ev.type) {
      case 'DAY_OPEN': {
        if (await tx.posTerminalDay.findUnique({ where: { clientId: ev.clientId } })) return 'DUPLICATE';
        await this.sessions.openDayTx(tx, actor, t, ev.clientId, { at, businessDate: ev.businessDate });
        return 'OK';
      }
      case 'DAY_CLOSE': {
        const day = await tx.posTerminalDay.findFirst({ where: { id: ev.dayId, terminalId: t.id } });
        if (!day) throw new Retry('Hari belum diterima server');
        if (day.status !== 'OPEN') return 'DUPLICATE';
        await this.sessions.closeDayTx(tx, actor, t, { at, dayId: day.id });
        return 'OK';
      }
      case 'SESSION_OPEN': {
        if (await tx.posDrawerSession.findUnique({ where: { clientId: ev.clientId } })) return 'DUPLICATE';
        if (!(await tx.posTerminalDay.findFirst({ where: { id: ev.dayId, terminalId: t.id } }))) throw new Retry('Hari belum diterima server');
        await this.sessions.openSessionTx(tx, actor, t, { clientId: ev.clientId, count: ev.count }, {
          at,
          dayId: ev.dayId,
          onClash: (o) => issue({ kind: 'SESSION_CLASH', entityType: 'SESSION', entityId: ev.clientId, serverValue: o.docNo, detail: { otherSessionId: o.id, otherTerminalId: o.terminalId } }),
        });
        return 'OK';
      }
      case 'SESSION_CLOSE': {
        const s = await this.session(tx, t, actor, ev.sessionId);
        if (s.status !== 'OPEN') return 'DUPLICATE';
        await this.sessions.closeTx(tx, actor, t, s, { count: ev.count, note: ev.note }, false, at);
        return 'OK';
      }
      case 'SALE': {
        if (await tx.posSale.findUnique({ where: { clientId: ev.clientId } })) return 'DUPLICATE';
        const s = await this.session(tx, t, actor, ev.sessionId);
        if (s.status !== 'OPEN') throw new DomainError('POS_SESSION_STATE_CONFLICT', `Sesi ${s.docNo} sudah ditutup di server sebelum struk ini diterima`);
        await this.number(tx, t, ev.docNo, ev.clientId, 'SALE', issue);
        const policy = await this.scope.policy(tx, t.companyId);
        let token: string | null = null;
        const lines = [];
        for (const l of ev.lines) {
          const needs = discountAuthority(l.discPct, { cashier: policy.maxDiscountCashier, head: policy.maxDiscountHead }) === 'PIN';
          if (needs && !token) token = await approval('DISCOUNT');
          lines.push({ ...l, overrideToken: needs ? token : null });
        }
        const sale = await this.sales.createTx(tx, actor, t, s.id, { clientId: ev.clientId, customerId: null, lines, payments: ev.payments.map((p) => ({ ...p, voucherCode: null })), credit: false, creditOverrideToken: null, expectedTotal: ev.total }, [], this.offlineSale(pack, at, ev.docNo, ev.priced, ev.total, ev.clientId, issue));
        await this.controls.recordVoids(tx, t, actor.userId, s.id, ev.voids ?? [], sale.id, true);
        return 'OK';
      }
      case 'RETURN': {
        if (await tx.posReturn.findUnique({ where: { clientId: ev.clientId } })) return 'DUPLICATE';
        const s = await this.session(tx, t, actor, ev.sessionId);
        if (s.status !== 'OPEN') throw new DomainError('POS_SESSION_STATE_CONFLICT', `Sesi ${s.docNo} sudah ditutup di server sebelum retur ini diterima`);
        const sale = await tx.posSale.findFirst({ where: { id: ev.saleId, companyId: t.companyId }, include: { lines: true } });
        if (!sale) throw new Retry('Struk asal belum diterima server');
        await this.number(tx, t, ev.docNo, ev.clientId, 'RETURN', issue);
        if (ev.exchange) await this.number(tx, t, ev.exchange.docNo, ev.exchange.clientId, 'SALE', issue);
        // POS-R12: the PIN is needed from the return amount (same figures the register computed).
        const amounts = ev.lines.map((r) => {
          const l = sale.lines.find((x) => x.id === r.saleLineId);
          return l ? lineAmount(l.netPrice.toString(), r.qty) : '0';
        });
        const total = receiptTotals(amounts, { vatRate: sale.vatRate.toString(), pricesIncludeVat: sale.pricesIncludeVat }).total;
        const policy = await this.scope.policy(tx, t.companyId);
        const overrideToken = Money.of(total).lessThan(policy.returnPinFrom) ? null : await approval('RETURN');
        const exchange = ev.exchange ? { lines: ev.exchange.lines.map((l) => ({ ...l, overrideToken: null })), payments: ev.exchange.payments.map((p) => ({ ...p, voucherCode: null })), expectedTotal: ev.exchange.total } : null;
        await this.returns.createTx(tx, actor, t, s, { clientId: ev.clientId, saleId: ev.saleId, lines: ev.lines, refundMethod: ev.refundMethod, refundProviderId: ev.refundProviderId, refundReference: ev.refundReference, reason: ev.reason, overrideToken, exchange }, {
          packId: pack.id,
          at,
          docNo: ev.docNo,
          exchangeClientId: ev.exchange?.clientId ?? null,
          exchange: ev.exchange ? this.offlineSale(pack, at, ev.exchange.docNo, ev.exchange.priced, ev.exchange.total, ev.exchange.clientId, issue) : undefined,
          onExceeds: (lines) => issue({ kind: 'RETURN_EXCEEDS', entityType: 'RETURN', entityId: ev.clientId, docNo: ev.docNo, detail: { saleNo: sale.docNo, lines } }),
        });
        return 'OK';
      }
      case 'VOID': {
        const s = await this.session(tx, t, actor, ev.sessionId);
        await this.controls.recordVoids(tx, t, actor.userId, s.id, ev.voids, null, true);
        return 'OK';
      }
      case 'DRAWER': {
        if (ev.sessionId) await this.session(tx, t, actor, ev.sessionId);
        await this.controls.recordDrawer(tx, t, actor.userId, ev.sessionId, ev.drawer);
        return 'OK';
      }
      case 'CASH_MOVE': {
        if (await tx.posCashMovement.findUnique({ where: { clientId: ev.clientId } })) return 'DUPLICATE';
        const s = await this.session(tx, t, actor, ev.sessionId);
        if (s.status !== 'OPEN') throw new DomainError('POS_SESSION_STATE_CONFLICT', `Sesi ${s.docNo} sudah ditutup di server`);
        const overrideToken = ev.kind === 'FLOAT_IN' ? null : await approval(ev.kind === 'DROP' ? 'CASH_DROP' : 'PETTY_CASH');
        await this.sessions.cashMoveTx(tx, actor, t, s, { clientId: ev.clientId, kind: ev.kind, amount: ev.amount, category: ev.category, notes: ev.notes, photo: ev.photo, overrideToken }, { at, packId: pack.id });
        return 'OK';
      }
    }
  }

  /** The cashier's own session on this terminal, locked; not there yet → wait for its SESSION_OPEN. */
  private async session(tx: Tx, t: TerminalRow, actor: Actor, id: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM pos.drawer_sessions WHERE id = ${id}::uuid FOR UPDATE`;
    if (!rows.length) throw new Retry('Sesi belum diterima server');
    const s = await tx.posDrawerSession.findUniqueOrThrow({ where: { id } });
    if (s.terminalId !== t.id || s.cashierId !== actor.userId) throw new DomainError('POS_SESSION_FORBIDDEN', 'Sesi milik terminal/kasir lain');
    return s;
  }

  /** POS-R20: the number must come from this terminal's blocks; otherwise it is kept and reported. */
  private async number(tx: Tx, t: TerminalRow, docNo: string, clientId: string, entityType: string, issue: (i: IssueIn) => Promise<void>): Promise<void> {
    const p = parseRangeDocNo(docNo);
    if (p && (await this.offline.useNumber(tx, t, p.prefix, p.n))) return;
    await issue({ kind: 'NUMBER_OUT_OF_RANGE', entityType, entityId: clientId, docNo, terminalValue: docNo });
  }

  private offlineSale(pack: Pack, at: Date, docNo: string, priced: OfflineSale['priced'], total: string, clientId: string, issue: (i: IssueIn) => Promise<void>): OfflineSale {
    return {
      packId: pack.id,
      at,
      docNo,
      snapshotHash: pack.snapshotHash,
      priced,
      total,
      onPriceDiff: (terminal, server) => issue({ kind: 'PRICE_DIFF', entityType: 'SALE', entityId: clientId, docNo, terminalValue: terminal, serverValue: server, detail: { snapshot: pack.snapshotHash } }),
    };
  }

  /**
   * POS-R21: the store head's PIN typed on the device. A valid one becomes a one-time override (so the
   * online rules apply unchanged); anything doubtful is still recorded — the sale happened — and reported.
   */
  private async approval(tx: Tx, t: TerminalRow, actor: Actor, pack: Pack, e: Envelope, clientId: string, kind: OverrideKind, issue: (i: IssueIn) => Promise<void>): Promise<string> {
    const a = e.approval;
    let approverId = actor.userId;
    let problem: string | null = null;
    if (!a || a.kind !== kind) problem = 'Tidak ada PIN Kepala Toko untuk aksi ini';
    else {
      approverId = a.approverId;
      if (!this.signedBy(pack, a.approverId, signedApprovalText(clientId, a.kind, a.value), a.signature)) problem = 'PIN Kepala Toko tidak bisa dibuktikan';
      else {
        const approver = await this.scope.users.actorOf(tx, t.companyId, a.approverId, { requestId: actor.requestId, ip: actor.ip });
        const prof = await tx.userProfile.findUnique({ where: { userId: a.approverId }, select: { pinSetAt: true } });
        if (!approver || !approver.permissions.has('pos.override.approve') || !canAccessBranch(approver, t.branchId)) problem = 'Penyetuju tidak lagi berhak menyetujui di toko ini';
        else if (prof?.pinSetAt && prof.pinSetAt > pack.createdAt) problem = 'PIN penyetuju sudah diganti sejak paket offline dibuat';
      }
    }
    if (problem) await issue({ kind: 'PIN_INVALID', entityType: kind, entityId: clientId, terminalValue: a?.approverId ?? null, detail: { reason: problem, kind } });
    const token = randomBytes(24).toString('base64url');
    await tx.posOverride.create({ data: { id: uuidv7(), companyId: t.companyId, terminalId: t.id, branchId: t.branchId, kind, cashierId: actor.userId, approverId, value: a?.value ?? null, context: problem ? `offline · ${problem}`.slice(0, 200) : 'offline', tokenHash: sha256(token), expiresAt: new Date(Date.now() + 180_000), offline: true } });
    return token;
  }

  private signedBy(pack: Pack, userId: string, text: string, signature: string): boolean {
    const k = pack.keys[userId];
    if (!k) return false;
    const expected = createHmac('sha256', Buffer.from(k.key, 'base64')).update(text).digest();
    const given = Buffer.from(signature, 'hex');
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  private async issue(db: Tx | PrismaService, t: TerminalRow, cashierId: string | null, clientId: string, i: IssueIn): Promise<void> {
    await db.posSyncIssue.createMany({
      data: [{ id: uuidv7(), companyId: t.companyId, branchId: t.branchId, terminalId: t.id, cashierId, kind: i.kind, clientId, entityType: i.entityType ?? null, entityId: i.entityId ?? null, docNo: i.docNo ?? null, terminalValue: i.terminalValue?.slice(0, 60) ?? null, serverValue: i.serverValue?.slice(0, 60) ?? null, detail: (i.detail ?? Prisma.JsonNull) as Prisma.InputJsonValue }],
      skipDuplicates: true,
    });
  }

  /** The event cannot be stored at all: kept whole as a "Perlu dicek" item so the queue moves on. */
  private async reject(t: TerminalRow, cashierId: string | null, clientId: string, message: string, detail: Record<string, unknown>): Promise<SyncResultDto> {
    if (isUuid(clientId)) await this.issue(this.prisma, t, cashierId, clientId, { kind: 'REJECTED', detail: { message, ...detail } });
    return { clientId, status: 'REJECTED', issues: ['REJECTED'], message };
  }
}

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
function clientIdOf(payload: string): string {
  try {
    const v = (JSON.parse(payload) as { clientId?: unknown }).clientId;
    return typeof v === 'string' ? v : '';
  } catch {
    return '';
  }
}
/** Rejected events are kept for the store head, without the photo bytes. */
function redact(e: SyncEvent): Record<string, unknown> {
  return e.type === 'CASH_MOVE' ? { ...e, photo: e.photo ? '(foto)' : null } : (e as unknown as Record<string, unknown>);
}
