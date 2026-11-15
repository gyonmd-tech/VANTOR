import { Injectable } from '@nestjs/common';
import { DomainError, Money, clock } from '@vantor/domain-kit';
import type { ChecklistItemDto, PeriodChecklistDto, PeriodDto } from '@vantor/contracts';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { InventoryFacade } from '../../inventory/public/inventory.facade.js';
import { SalesFacade } from '../../sales/public/sales.facade.js';
import { DistributionFacade } from '../../distribution/public/distribution.facade.js';
import { PosFacade } from '../../pos/public/pos.facade.js';
import { AccountingFacade } from '../public/accounting.facade.js';
import { compareYm, lastDay, periodLabel, prevPeriod, type Ym } from '../domain/periods.js';
import { LedgerService } from './ledger.service.js';
import { type Db, toDate } from './support.js';

/** Rounding of thousands of postings may leave a few rupiah between the ledger and the sub-ledgers. */
const TOLERANCE = 10;
/** End of a Jakarta calendar day as a UTC instant. */
const endOfDayJakarta = (date: string) => new Date(Date.parse(`${date}T23:59:59.999Z`) - 7 * 3600_000);

/** Periods, close checklist, close / reopen (ADR-018, spec C9). */
@Injectable()
export class PeriodsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly inventory: InventoryFacade,
    private readonly sales: SalesFacade,
    private readonly distribution: DistributionFacade,
    private readonly pos: PosFacade,
    private readonly facade: AccountingFacade,
  ) {}

  async list(actor: Actor): Promise<PeriodDto[]> {
    const rows = await this.prisma.fiscalPeriod.findMany({ where: { companyId: actor.companyId }, orderBy: [{ year: 'desc' }, { month: 'desc' }] });
    const counts = await this.prisma.$queryRaw<{ period_id: string; n: bigint; redirected: bigint }[]>`
      SELECT period_id, COUNT(*) AS n, COUNT(redirected_from) AS redirected FROM accounting.journal_entries
      WHERE company_id = ${actor.companyId}::uuid GROUP BY period_id`;
    const byId = new Map(counts.map((c) => [c.period_id, c]));
    const names = await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.closedBy).filter((x): x is string => !!x) } }, select: { id: true, fullName: true } });
    return rows.map((r) => ({
      id: r.id,
      year: r.year,
      month: r.month,
      label: periodLabel(r),
      status: r.status as 'OPEN' | 'CLOSED',
      closedAt: r.closedAt?.toISOString() ?? null,
      closedBy: names.find((n) => n.id === r.closedBy)?.fullName ?? null,
      journalCount: Number(byId.get(r.id)?.n ?? 0),
      redirectedCount: Number(byId.get(r.id)?.redirected ?? 0),
    }));
  }

  /** Balance (debit − credit) of the account behind a posting key, up to a date. */
  private async keyBalance(db: Db, companyId: string, key: string, to: string): Promise<Money> {
    const rows = await db.$queryRaw<{ v: string | null }[]>`
      SELECT SUM(l.debit - l.credit)::text AS v FROM accounting.journal_lines l
      JOIN accounting.account_mappings m ON m.account_id = l.account_id AND m.company_id = l.company_id
      WHERE l.company_id = ${companyId}::uuid AND m.key = ${key} AND l.entry_date <= ${toDate(to)}`;
    return Money.of(rows[0]?.v ?? '0');
  }

  async checklist(actor: Actor, p: Ym, db: Db = this.prisma): Promise<PeriodChecklistDto> {
    const companyId = actor.companyId;
    const end = lastDay(p);
    const endTs = endOfDayJakarta(end);
    const items: ChecklistItemDto[] = [];

    const prev = prevPeriod(p);
    const prevRow = await db.fiscalPeriod.findUnique({ where: { companyId_year_month: { companyId, year: prev.year, month: prev.month } } });
    const prevHasJournals = prevRow ? (await db.journalEntry.count({ where: { periodId: prevRow.id } })) > 0 : false;
    items.push({ key: 'previous', label: `Periode ${periodLabel(prev)} sudah ditutup`, ok: !prevHasJournals || prevRow?.status === 'CLOSED', blocking: true, detail: prevHasJournals && prevRow?.status !== 'CLOSED' ? 'Tutup periode sebelumnya lebih dulu' : 'OK' });

    const pending = await db.outboxEvent.groupBy({ by: ['status'], where: { companyId, status: { in: ['PENDING', 'FAILED'] }, occurredAt: { lte: endTs } }, _count: true });
    const nPending = pending.reduce((a, r) => a + r._count, 0);
    items.push({ key: 'outbox', label: 'Antrean event akuntansi bersih', ok: nPending === 0, blocking: true, detail: nPending === 0 ? 'Tidak ada event tertunda/gagal' : `${nPending} event tertunda atau gagal (lihat Analitik sistem)` });

    const stock = Money.sum([...(await this.inventory.ledgerValueByWarehouse(db, companyId, endTs)).values()].map((v) => Money.of(v)));
    const inv = await this.keyBalance(db, companyId, 'INVENTORY', end);
    const invDiff = inv.minus(stock);
    // Every stock document's value is rounded to the sen once (its journal, or the receipt cost a
    // POS session journal sums), while the stock book rounds once over all movements: the two may
    // drift by at most Rp 0,005 per stock document.
    const nInv = await db.$queryRaw<{ n: string }[]>`
      SELECT COUNT(DISTINCT source_id)::text AS n FROM inventory.stock_movements
      WHERE company_id = ${companyId}::uuid AND occurred_at <= ${endTs}`;
    const invTol = Math.max(TOLERANCE, Number(nInv[0]?.n ?? 0) * 0.005);
    items.push({ key: 'inventory', label: 'Persediaan buku besar = nilai buku stok', ok: Math.abs(Number(invDiff.toString())) <= invTol, blocking: true, detail: `Buku besar ${inv.format()} · buku stok ${stock.format()} · selisih ${invDiff.format()} (batas pembulatan ${Money.of(invTol.toFixed(2)).format()})` });

    const apGl = Money.zero().minus(await this.keyBalance(db, companyId, 'AP', end));
    const sub = await db.$queryRaw<{ v: string | null }[]>`
      SELECT (COALESCE((SELECT SUM(amount) FROM accounting.ap_items WHERE company_id = ${companyId}::uuid AND doc_date <= ${toDate(end)}), 0)
            - COALESCE((SELECT SUM(a.amount) FROM accounting.payment_allocations a JOIN accounting.supplier_payments p ON p.id = a.payment_id
                        WHERE p.company_id = ${companyId}::uuid AND p.status = 'POSTED' AND p.payment_date <= ${toDate(end)}), 0))::text AS v`;
    const apSub = Money.of(sub[0]?.v ?? '0');
    const apDiff = apGl.minus(apSub);
    items.push({ key: 'ap', label: 'Utang usaha = total sisa tagihan', ok: Math.abs(Number(apDiff.toString())) <= TOLERANCE, blocking: true, detail: `Buku besar ${apGl.format()} · sub-ledger ${apSub.format()} · selisih ${apDiff.format()}` });

    const arGl = await this.keyBalance(db, companyId, 'AR', end);
    const arSub = Money.of(await this.sales.arOutstanding(db, companyId, end));
    const arDiff = arGl.minus(arSub);
    items.push({ key: 'ar', label: 'Piutang usaha = total sisa faktur', ok: Math.abs(Number(arDiff.toString())) <= TOLERANCE, blocking: true, detail: `Buku besar ${arGl.format()} · sub-ledger ${arSub.format()} · selisih ${arDiff.format()}` });

    // DST-R12 (ADR-024): what the Kas Sopir accounts hold = advance + cash collected of trips not closed yet.
    const kasGl = Money.of(await this.facade.driverCashBalance(db, companyId, end));
    const kasSub = Money.of(await this.distribution.driverCashOutstanding(db, companyId, end));
    const kasDiff = kasGl.minus(kasSub);
    items.push({ key: 'driverCash', label: 'Kas Sopir = uang di trip yang belum ditutup', ok: Math.abs(Number(kasDiff.toString())) <= TOLERANCE, blocking: true, detail: `Buku besar ${kasGl.format()} · trip belum ditutup ${kasSub.format()} · selisih ${kasDiff.format()}` });

    // M7 (ADR-026): register sessions journal when they close — none may stay open into the closed period.
    const openSessions = await this.pos.openSessions(db, companyId, end);
    items.push({ key: 'posSessions', label: 'Semua sesi kasir sudah ditutup', ok: openSessions === 0, blocking: true, detail: openSessions === 0 ? 'Tidak ada sesi kasir yang berjalan' : `${openSessions} sesi kasir masih berjalan — kasir menutup sesi (hitung laci) dulu` });
    for (const [key, label, mapping, sub, sign] of [
      ['drawerCash', 'Kas Laci = modal sesi kasir yang masih berjalan', 'DRAWER_CASH', await this.pos.openFloats(db, companyId, end), 1],
      ['cardReceivable', 'Piutang EDC/QRIS = transaksi yang belum dicairkan', 'CARD_RECEIVABLE', await this.pos.cardOutstanding(db, companyId, end), 1],
      ['vouchers', 'Utang voucher = sisa voucher toko', 'VOUCHER_LIABILITY', await this.pos.voucherOutstanding(db, companyId, end), -1],
    ] as const) {
      const gl = (await this.keyBalance(db, companyId, mapping, end)).times(sign);
      const diff = gl.minus(sub);
      items.push({ key, label, ok: Math.abs(Number(diff.toString())) <= TOLERANCE, blocking: true, detail: `Buku besar ${gl.format()} · sub-ledger ${Money.of(sub).format()} · selisih ${diff.format()}` });
    }

    const grni = Money.zero().minus(await this.keyBalance(db, companyId, 'GRNI', end));
    items.push({ key: 'grni', label: 'Barang diterima belum ditagih (GRNI)', ok: true, blocking: false, detail: `Saldo ${grni.format()}` });

    const from = toDate(`${end.slice(0, 8)}01`);
    const to = toDate(end);
    const waiting =
      (await db.supplierPayment.count({ where: { companyId, status: 'PENDING_APPROVAL', paymentDate: { gte: from, lte: to } } })) +
      (await db.cashVoucher.count({ where: { companyId, status: 'PENDING_APPROVAL', voucherDate: { gte: from, lte: to } } })) +
      (await db.manualJournal.count({ where: { companyId, status: 'PENDING_APPROVAL', entryDate: { gte: from, lte: to } } }));
    items.push({ key: 'documents', label: 'Dokumen keuangan menunggu approval', ok: waiting === 0, blocking: false, detail: waiting === 0 ? 'Tidak ada' : `${waiting} dokumen — setelah ditutup akan dijurnal di periode berikutnya` });

    const period = await this.ledger.ensurePeriodRead(db, companyId, p);
    const dto = (await this.list(actor)).find((x) => x.year === p.year && x.month === p.month) ?? { ...period, label: periodLabel(p), closedAt: null, closedBy: null, journalCount: 0, redirectedCount: 0 };
    return { period: dto, items, canClose: dto.status === 'OPEN' && items.every((i) => !i.blocking || i.ok) };
  }

  close(actor: Actor, p: Ym): Promise<PeriodDto> {
    return this.prisma.tx(async (tx) => {
      const row = await this.ledger.ensurePeriod(tx, actor.companyId, p);
      await tx.$queryRaw`SELECT id FROM accounting.fiscal_periods WHERE id = ${row.id}::uuid FOR UPDATE`;
      if (row.status === 'CLOSED') throw new DomainError('ACC_PERIOD_STATE_CONFLICT', `Periode ${periodLabel(p)} sudah ditutup`);
      const c = await this.checklist(actor, p, tx);
      if (!c.canClose) throw new DomainError('ACC_PERIOD_NOT_READY', `Checklist belum lengkap: ${c.items.filter((i) => i.blocking && !i.ok).map((i) => i.label).join('; ')}`);
      await tx.fiscalPeriod.update({ where: { id: row.id }, data: { status: 'CLOSED', closedAt: clock.now(), closedBy: actor.userId } });
      await this.audit.record(tx, actor, { action: 'CLOSE', entity: 'accounting.period', entityId: row.id, after: { period: periodLabel(p) } });
      return (await this.listIn(tx, actor)).find((x) => x.id === row.id)!;
    });
  }

  /** Only the latest closed period can be reopened, with a reason (audit). */
  reopen(actor: Actor, p: Ym, reason: string): Promise<PeriodDto> {
    return this.prisma.tx(async (tx) => {
      const row = await tx.fiscalPeriod.findUnique({ where: { companyId_year_month: { companyId: actor.companyId, year: p.year, month: p.month } } });
      if (!row || row.status !== 'CLOSED') throw new DomainError('ACC_PERIOD_STATE_CONFLICT', `Periode ${periodLabel(p)} tidak dalam status tertutup`);
      const later = await tx.fiscalPeriod.findMany({ where: { companyId: actor.companyId, status: 'CLOSED' } });
      if (later.some((x) => compareYm(x, p) > 0)) throw new DomainError('ACC_PERIOD_STATE_CONFLICT', 'Buka ulang periode tertutup terakhir lebih dulu');
      await tx.fiscalPeriod.update({ where: { id: row.id }, data: { status: 'OPEN', closedAt: null, closedBy: null } });
      await this.audit.record(tx, actor, { action: 'REOPEN', entity: 'accounting.period', entityId: row.id, after: { period: periodLabel(p), reason } });
      return (await this.listIn(tx, actor)).find((x) => x.id === row.id)!;
    });
  }

  private async listIn(tx: Tx, actor: Actor): Promise<PeriodDto[]> {
    const rows = await tx.fiscalPeriod.findMany({ where: { companyId: actor.companyId } });
    return rows.map((r) => ({ id: r.id, year: r.year, month: r.month, label: periodLabel(r), status: r.status as 'OPEN' | 'CLOSED', closedAt: r.closedAt?.toISOString() ?? null, closedBy: r.closedBy ? actor.fullName : null, journalCount: 0, redirectedCount: 0 }));
  }
}
