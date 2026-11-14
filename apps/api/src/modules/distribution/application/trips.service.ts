import { Injectable } from '@nestjs/common';
import { DomainError, Money, uuidv7, clock } from '@vantor/domain-kit';
import {
  PHOTO_MAX_BYTES,
  SIGNATURE_MAX_BYTES,
  type DistListQuery,
  type ExpenseStatus,
  type OfflineConflictDto,
  type OfflineOpKind,
  type OfflineOpResult,
  type Paginated,
  type StopCollectDto,
  type StopConfirmDto,
  type StopKind,
  type StopStatus,
  type TripCandidateDto,
  type TripDto,
  type TripExpenseInputDto,
  type TripStatus,
  type TripSummaryDto,
} from '@vantor/contracts';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { OutboxService } from '../../../platform/outbox/outbox.service.js';
import { makeEvent } from '../../../platform/outbox/domain-event.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { ApprovalFacade } from '../../core/approvals/public/approval.facade.js';
import type { JournalDraft } from '../../accounting/public/accounting.facade.js';
import {
  EXPENSE_KEYS,
  assertCod,
  assertReason,
  assertStopPending,
  assertTripAction,
  cashPosition,
  decodeImage,
  deliveryStopStatus,
  expenseNeedsApproval,
  pickupStopStatus,
  settle,
} from '../domain/distribution.js';
import { DistributionEvents, type TripEventPayload } from '../public/events.js';
import { DistributionScope, type Db, dateOnly, jakartaToday, toDate } from './support.js';
import { TripViewService, type StopDoc, type TripRow } from './trip-view.service.js';

/** Who is acting on a trip: its own driver at /driver (DST-R08) or the office (Dispatcher / finance). */
export type Via = 'DRIVER' | 'DISPATCHER';
type TripData = { warehouseId: string; vehicleId: string; driverId: string; helperId: string | null; tripDate: string; cashAdvance: string; advanceAccountId: string | null; notes: string | null; stops: { kind: StopKind; docId: string }[] };
type OpMeta = { clientOpId: string; occurredAt?: string };
const ACTIVE: TripStatus[] = ['PLANNED', 'DEPARTED'];

/** Trips (spec m6 D3–D9): plan, depart, proof of delivery, collections, expenses, return, settlement. */
@Injectable()
export class TripsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly numbering: NumberingFacade,
    private readonly approvals: ApprovalFacade,
    private readonly scope: DistributionScope,
    private readonly view: TripViewService,
  ) {}

  // ── Access ──
  /**
   * DST-R08, checked on every action: a driver only touches trips whose `driver_id` is his own
   * employee record; the office needs access to the trip's branch. Returns the actor used for the
   * owning modules' facades — a verified driver acts within the branch of his trip.
   */
  private async access(db: Db, actor: Actor, trip: { driverId: string; branchId: string; warehouseId: string }, via: Via): Promise<Actor> {
    if (via === 'DRIVER') {
      const me = await this.scope.driverOf(db, actor);
      if (me.id !== trip.driverId) throw new DomainError('DST_TRIP_FORBIDDEN', 'Trip ini bukan milik Anda');
      return { ...actor, branchIds: [...new Set([...actor.branchIds, trip.branchId])] };
    }
    await this.scope.warehouse(db, actor, trip.warehouseId);
    return actor;
  }

  private async lock(tx: Tx, actor: Actor, id: string, via: Via): Promise<{ trip: TripRow; op: Actor }> {
    await tx.$queryRaw`SELECT id FROM distribution.trips WHERE id = ${id}::uuid FOR UPDATE`;
    const trip = await tx.trip.findFirst({ where: { id, companyId: actor.companyId }, include: { stops: { orderBy: { seq: 'asc' } }, expenses: true } });
    if (!trip) throw new DomainError('DST_TRIP_NOT_FOUND', 'Trip tidak ditemukan');
    return { trip, op: await this.access(tx, actor, trip, via) };
  }

  /** Office cash/bank accounts for the advance (Dispatcher) and the deposit (finance). */
  cashAccounts(actor: Actor) {
    return this.scope.accounting.officeCashAccounts(this.prisma, actor.companyId);
  }

  // ── Planning (D3) ──
  candidates(actor: Actor, warehouseId: string, exceptTripId?: string): Promise<TripCandidateDto[]> {
    return this.scope.warehouse(this.prisma, actor, warehouseId).then((wh) => this.view.candidates(this.prisma, actor, wh.id, exceptTripId));
  }

  create(actor: Actor, dto: TripData): Promise<TripDto> {
    return this.prisma.tx(
      async (tx) => {
        const wh = await this.scope.warehouse(tx, actor, dto.warehouseId);
        const head = await this.header(tx, actor, dto);
        const id = uuidv7();
        const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'TRP', branchId: wh.branchId, date: toDate(dto.tripDate) });
        await tx.trip.create({ data: { id, companyId: actor.companyId, docNo, branchId: wh.branchId, warehouseId: wh.id, status: 'PLANNED', createdBy: actor.userId, ...head } });
        await this.writeStops(tx, actor, id, wh.id, dto.stops);
        await this.audit.record(tx, actor, { action: 'CREATE', entity: 'distribution.trip', entityId: id, after: { docNo, stops: dto.stops.length, cashAdvance: head.cashAdvance } });
        return this.load(tx, actor, id);
      },
      { timeoutMs: 60_000 },
    );
  }

  update(actor: Actor, id: string, version: number, dto: TripData): Promise<TripDto> {
    return this.prisma.tx(
      async (tx) => {
        const { trip } = await this.lock(tx, actor, id, 'DISPATCHER');
        if (trip.version !== version) throw new DomainError('DST_TRIP_VERSION_CONFLICT', 'Trip sudah diubah orang lain. Muat ulang.');
        assertTripAction(trip.status as TripStatus, 'edit');
        if (dto.warehouseId !== trip.warehouseId) throw new DomainError('DST_TRIP_WAREHOUSE_FIXED', 'Gudang asal trip tidak bisa diganti — batalkan dan buat trip baru');
        const head = await this.header(tx, actor, dto);
        await this.scope.sales.setTrip(tx, actor, trip.stops.filter((s) => s.kind === 'DELIVERY').map((s) => s.docId), null);
        await tx.tripStop.deleteMany({ where: { tripId: id } });
        await tx.trip.update({ where: { id }, data: { ...head, version: { increment: 1 } } });
        await this.writeStops(tx, actor, id, trip.warehouseId, dto.stops);
        await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'distribution.trip', entityId: id, after: { docNo: trip.docNo, stops: dto.stops.length } });
        return this.load(tx, actor, id);
      },
      { timeoutMs: 60_000 },
    );
  }

  cancel(actor: Actor, id: string): Promise<TripDto> {
    return this.prisma.tx(async (tx) => {
      const { trip } = await this.lock(tx, actor, id, 'DISPATCHER');
      assertTripAction(trip.status as TripStatus, 'cancel');
      await this.scope.sales.setTrip(tx, actor, trip.stops.filter((s) => s.kind === 'DELIVERY').map((s) => s.docId), null);
      await tx.trip.update({ where: { id }, data: { status: 'CANCELLED', version: { increment: 1 } } });
      await this.audit.record(tx, actor, { action: 'CANCEL', entity: 'distribution.trip', entityId: id, after: { docNo: trip.docNo } });
      return this.load(tx, actor, id);
    });
  }

  private async header(tx: Tx, actor: Actor, dto: TripData) {
    const v = (await this.scope.org.vehicles(tx, actor.companyId, [dto.vehicleId])).get(dto.vehicleId);
    if (!v || !v.isActive) throw new DomainError('DST_VEHICLE_NOT_FOUND', 'Armada tidak ditemukan atau nonaktif');
    const crew = await this.scope.org.employees(tx, actor.companyId, [dto.driverId, dto.helperId]);
    const driver = crew.get(dto.driverId);
    if (!driver || !driver.isActive || driver.position !== 'DRIVER') throw new DomainError('DST_DRIVER_NOT_FOUND', 'Sopir tidak ditemukan atau nonaktif');
    if (dto.helperId && (!crew.get(dto.helperId)?.isActive || dto.helperId === dto.driverId)) throw new DomainError('DST_HELPER_NOT_FOUND', 'Kenek tidak ditemukan atau nonaktif');
    const advance = Money.of(dto.cashAdvance).round();
    if (advance.greaterThan(0)) {
      if (!dto.advanceAccountId) throw new DomainError('DST_ADVANCE_ACCOUNT_REQUIRED', 'Pilih rekening kas kantor untuk uang jalan');
      const acc = await this.scope.accounting.cashAccount(tx, actor.companyId, dto.advanceAccountId);
      if (!acc.isActive || (acc.kind !== 'CASH' && acc.kind !== 'BANK')) throw new DomainError('DST_ADVANCE_ACCOUNT_INVALID', 'Uang jalan dibayar dari rekening kas/bank kantor yang aktif');
    }
    return { vehicleId: v.id, driverId: driver.id, helperId: dto.helperId, tripDate: toDate(dto.tripDate), cashAdvance: advance.toString(), advanceAccountId: advance.greaterThan(0) ? dto.advanceAccountId : null, notes: dto.notes };
  }

  /** DST-R03: only documents that are ready, from this warehouse, and not on another active trip. */
  private async writeStops(tx: Tx, actor: Actor, tripId: string, warehouseId: string, stops: { kind: StopKind; docId: string }[]): Promise<void> {
    const keys = stops.map((s) => `${s.kind}:${s.docId}`);
    if (new Set(keys).size !== keys.length) throw new DomainError('DST_DUPLICATE_STOP', 'Ada dokumen yang dimasukkan dua kali');
    const docs = await this.view.docs(tx, actor.companyId, { refs: stops });
    const byKey = new Map(docs.map((d) => [`${d.kind}:${d.docId}`, d]));
    const taken = await tx.tripStop.findFirst({ where: { OR: stops.map((s) => ({ kind: s.kind, docId: s.docId })), tripId: { not: tripId }, trip: { status: { in: ACTIVE } } }, select: { docNo: true, trip: { select: { docNo: true } } } });
    if (taken) throw new DomainError('DST_DUPLICATE_STOP', `${taken.docNo} sudah ada di trip ${taken.trip.docNo}`);
    const rows = stops.map((s, i) => {
      const d = byKey.get(`${s.kind}:${s.docId}`);
      if (!d) throw new DomainError('DST_STOP_DOC_NOT_FOUND', 'Dokumen drop tidak ditemukan');
      this.assertReady(d, warehouseId);
      return { id: uuidv7(), tripId, seq: i + 1, kind: d.kind, docId: d.docId, docNo: d.docNo, partnerId: d.partnerId, partnerName: d.partnerName.slice(0, 150), address: d.address?.slice(0, 300) ?? null, phone: d.phone, status: 'PENDING' };
    });
    await this.scope.sales.setTrip(tx, actor, stops.filter((s) => s.kind === 'DELIVERY').map((s) => s.docId), tripId);
    await tx.tripStop.createMany({ data: rows });
  }

  private assertReady(d: StopDoc, warehouseId: string): void {
    if (d.warehouseId !== warehouseId) throw new DomainError('DST_STOP_WAREHOUSE_MISMATCH', `${d.docNo} bukan dari gudang trip ini`);
    const ok =
      d.kind === 'DELIVERY' ? d.status === 'DRAFT' && !!d.delivery?.pickedAt : d.kind === 'TRANSFER' ? d.status === 'APPROVED' : d.kind === 'RETURN_PICKUP' ? d.status === 'APPROVED' : d.status === 'APPROVED' || d.status === 'PARTIAL';
    if (!ok) {
      const why = d.kind === 'DELIVERY' ? 'belum siap muat (pick list belum selesai)' : d.kind === 'PO_PICKUP' ? 'bukan PO terbuka yang ditandai "dijemput armada"' : 'belum disetujui atau sudah diproses';
      throw new DomainError('DST_STOP_NOT_READY', `${d.docNo} ${why}`);
    }
  }

  // ── Depart (D4): one transaction for every stop + the cash advance ──
  depart(actor: Actor, id: string, dto: { kmStart: number | null }, via: Via): Promise<TripDto> {
    return this.prisma
      .tx(
        async (tx) => {
          const { trip, op } = await this.lock(tx, actor, id, via);
          assertTripAction(trip.status as TripStatus, 'depart');
          const today = jakartaToday();
          const driver = (await this.scope.org.employees(tx, actor.companyId, [trip.driverId])).get(trip.driverId)!;
          // Fixed lock order: deliveries, then transfers, by document id.
          for (const s of [...trip.stops].filter((x) => x.kind === 'DELIVERY').sort((a, b) => a.docId.localeCompare(b.docId))) await this.scope.sales.departDelivery(tx, op, s.docId);
          for (const s of [...trip.stops].filter((x) => x.kind === 'TRANSFER').sort((a, b) => a.docId.localeCompare(b.docId))) await this.scope.inventory.shipTransfer(tx, op, s.docId);
          const kas = await this.scope.accounting.driverAccount(tx, actor.companyId, { id: driver.id, name: driver.name }, trip.branchId);
          if (Money.of(trip.cashAdvance.toString()).greaterThan(0)) {
            await this.scope.accounting.assertPeriodOpen(tx, actor.companyId, today);
            const office = await this.scope.accounting.cashAccount(tx, actor.companyId, trip.advanceAccountId!);
            await this.scope.accounting.postDocument(
              tx,
              actor.companyId,
              {
                date: today,
                sourceType: 'TRIP_ADVANCE',
                sourceId: trip.id,
                sourceNo: trip.docNo,
                description: `Uang jalan ${trip.docNo} — ${driver.name}`,
                lines: [
                  { accountId: kas.accountId, branchId: kas.branchId, debit: trip.cashAdvance.toFixed(2), credit: '0.00' },
                  { accountId: office.accountId, branchId: office.branchId, debit: '0.00', credit: trip.cashAdvance.toFixed(2) },
                ],
              },
              actor.userId,
            );
          }
          await tx.trip.update({ where: { id }, data: { status: 'DEPARTED', departedAt: clock.now(), kmStart: dto.kmStart, driverCashAccountId: kas.id, version: { increment: 1 } } });
          await this.event(tx, actor, DistributionEvents.TripDeparted, trip, { stops: trip.stops.length, cashAdvance: trip.cashAdvance.toFixed(2) });
          await this.audit.record(tx, actor, { action: 'DEPART', entity: 'distribution.trip', entityId: id, after: { docNo: trip.docNo, via, cashAdvance: trip.cashAdvance.toFixed(2) } });
        },
        { timeoutMs: 120_000 },
      )
      .then(() => this.get(actor, id, via));
  }

  // ── Stop confirmation (D5, D6) ──
  confirmStop(actor: Actor, tripId: string, stopId: string, dto: StopConfirmDto, via: Via): Promise<OfflineOpResult> {
    return this.runOp(actor, tripId, 'STOP_CONFIRM', dto, via, { stopId, receiverName: dto.receiverName, reason: dto.reason, lines: dto.lines ?? null, pickedUp: dto.pickedUp ?? null, payment: dto.payment ?? null, hasPhoto: !!dto.photo, hasSignature: !!dto.signature }, async (tx, trip, op) => {
      assertTripAction(trip.status as TripStatus, 'confirmStop');
      const stop = trip.stops.find((s) => s.id === stopId);
      if (!stop) throw new DomainError('DST_STOP_NOT_FOUND', 'Drop tidak ditemukan');
      assertStopPending(stop.status as StopStatus);
      const kind = stop.kind as StopKind;
      let status: StopStatus;
      let invoiceId: string | null = null;
      if (kind === 'DELIVERY') {
        const brief = (await this.scope.sales.deliveryBriefs(tx, actor.companyId, { ids: [stop.docId] }))[0]!;
        const customer = (await this.scope.partners.customers(tx, actor.companyId, [brief.customerId])).get(brief.customerId)!;
        const given = new Map((dto.lines ?? []).map((l) => [l.deliveryLineId, l.qtyAccepted]));
        for (const k of given.keys()) if (!brief.lines.some((l) => l.id === k)) throw new DomainError('DST_STOP_LINE_NOT_FOUND', 'Baris surat jalan tidak ditemukan');
        const lines = brief.lines.map((l) => ({ deliveryLineId: l.id, qty: l.qty, qtyAccepted: given.get(l.id) ?? l.qty }));
        status = deliveryStopStatus(lines);
        assertReason(status, dto.reason);
        assertCod({ cod: customer.cod, status, hasPayment: !!dto.payment });
        if (status !== 'REJECTED' && !dto.receiverName) throw new DomainError('DST_RECEIVER_REQUIRED', 'Isi nama penerima');
        const res = await this.scope.sales.confirmDelivery(tx, op, stop.docId, { receiverName: dto.receiverName ?? 'Ditolak', notes: dto.reason, lines });
        invoiceId = res.invoice?.id ?? null;
        // DST-R07: the COD drop is paid in full — the amount is the invoice, not what the phone computed.
        if (dto.payment && res.invoice && Money.of(res.invoice.total).greaterThan(0)) {
          await this.collectTx(tx, op, trip, stop.id, { customerId: brief.customerId, method: dto.payment.method, amount: res.invoice.total, invoiceId: res.invoice.id, giroNo: dto.payment.giroNo, giroBank: dto.payment.giroBank, giroDueDate: dto.payment.giroDueDate, notes: `COD ${stop.docNo}` }, true);
        }
      } else {
        status = pickupStopStatus(kind, dto.pickedUp ?? []);
        assertReason(status, dto.reason);
      }
      for (const [img, attKind, max] of [[dto.photo, 'PHOTO', PHOTO_MAX_BYTES], [dto.signature, 'SIGNATURE', SIGNATURE_MAX_BYTES]] as const) {
        if (!img) continue;
        const f = decodeImage(img, max);
        await tx.tripAttachment.create({ data: { id: uuidv7(), companyId: actor.companyId, tripId: trip.id, stopId: stop.id, kind: attKind, mime: f.mime, size: f.data.length, data: new Uint8Array(f.data), createdBy: actor.userId } });
      }
      await tx.tripStop.update({
        where: { id: stop.id },
        data: {
          status,
          reason: dto.reason,
          receiverName: dto.receiverName,
          pickedUp: kind === 'DELIVERY' || !dto.pickedUp ? Prisma.DbNull : (dto.pickedUp as Prisma.InputJsonValue),
          confirmedVia: via,
          confirmedBy: actor.userId,
          confirmedAt: clock.now(),
          occurredAt: dto.occurredAt ? new Date(dto.occurredAt) : clock.now(),
          gpsLat: dto.gps ? dto.gps.lat.toFixed(6) : null,
          gpsLng: dto.gps ? dto.gps.lng.toFixed(6) : null,
          gpsAccuracy: dto.gps?.accuracy !== undefined ? Math.round(dto.gps.accuracy) : null,
          invoiceId,
        },
      });
      await this.audit.record(tx, actor, { action: 'CONFIRM_STOP', entity: 'distribution.trip', entityId: trip.id, after: { docNo: trip.docNo, stop: stop.docNo, status, via, gps: !!dto.gps, paid: !!dto.payment } });
    });
  }

  /** D6: the driver collects open invoices of the customer at this drop (oldest first). */
  collect(actor: Actor, tripId: string, stopId: string, dto: StopCollectDto, via: Via): Promise<OfflineOpResult> {
    return this.runOp(actor, tripId, 'COLLECTION', dto, via, { stopId, method: dto.method, amount: dto.amount, giroNo: dto.giroNo }, async (tx, trip, op) => {
      assertTripAction(trip.status as TripStatus, 'collect');
      const stop = trip.stops.find((s) => s.id === stopId);
      if (!stop || stop.kind !== 'DELIVERY' || !stop.partnerId) throw new DomainError('DST_STOP_NOT_FOUND', 'Tagihan hanya untuk drop pelanggan pada trip ini');
      await this.collectTx(tx, op, trip, stop.id, { customerId: stop.partnerId, method: dto.method, amount: dto.amount, invoiceId: null, giroNo: dto.giroNo, giroBank: dto.giroBank, giroDueDate: dto.giroDueDate, notes: dto.notes }, false);
      await this.audit.record(tx, actor, { action: 'COLLECT', entity: 'distribution.trip', entityId: trip.id, after: { docNo: trip.docNo, stop: stop.docNo, method: dto.method, amount: dto.amount, via } });
    });
  }

  private async collectTx(tx: Tx, op: Actor, trip: TripRow, stopId: string, p: { customerId: string; method: 'CASH' | 'GIRO'; amount: string; invoiceId: string | null; giroNo?: string | null; giroBank?: string | null; giroDueDate?: string | null; notes?: string | null }, isCod: boolean) {
    if (!trip.driverCashAccountId) throw new DomainError('DST_TRIP_STATE_CONFLICT', 'Trip belum berangkat');
    const driver = (await this.scope.org.employees(tx, op.companyId, [trip.driverId])).get(trip.driverId)!;
    const r = await this.scope.sales.recordDriverReceipt(tx, op, { ...p, receiptDate: jakartaToday(), driver: { employeeId: driver.id, name: driver.name, cashAccountId: trip.driverCashAccountId } });
    await tx.tripCollection.create({ data: { id: uuidv7(), tripId: trip.id, stopId, receiptId: r.id, receiptNo: r.docNo, customerId: p.customerId, method: p.method, amount: r.amount, isCod } });
  }

  // ── Expenses (D7) ──
  addExpense(actor: Actor, tripId: string, dto: TripExpenseInputDto, via: Via): Promise<OfflineOpResult> {
    return this.runOp(actor, tripId, 'EXPENSE', dto, via, { kind: dto.kind, amount: dto.amount, notes: dto.notes, hasPhoto: !!dto.photo }, async (tx, trip) => {
      assertTripAction(trip.status as TripStatus, 'expense');
      const id = uuidv7();
      let attachmentId: string | null = null;
      if (dto.photo) {
        const f = decodeImage(dto.photo, PHOTO_MAX_BYTES);
        attachmentId = uuidv7();
        await tx.tripAttachment.create({ data: { id: attachmentId, companyId: actor.companyId, tripId: trip.id, expenseId: id, kind: 'RECEIPT', mime: f.mime, size: f.data.length, data: new Uint8Array(f.data), createdBy: actor.userId } });
      }
      let status: ExpenseStatus = 'APPROVED';
      if (expenseNeedsApproval(dto.amount, await this.scope.expenseApprovalMin(tx, actor.companyId))) {
        const driver = (await this.scope.org.employees(tx, actor.companyId, [trip.driverId])).get(trip.driverId);
        const r = await this.approvals.submit(tx, actor, {
          docType: 'TRIP_EXPENSE',
          docId: id,
          docNo: `${trip.docNo}-B${trip.expenses.length + 1}`,
          amount: Money.of(dto.amount).round().toString(),
          branchId: trip.branchId,
          summary: { title: `Biaya ${dto.kind} — ${trip.docNo}`, lines: [{ label: 'Sopir', value: driver?.name ?? '?' }, { label: 'Catatan', value: dto.notes ?? '-' }, { label: 'Foto struk', value: attachmentId ? 'Ada' : 'Tidak ada' }] },
        });
        status = r.status === 'AUTO_APPROVED' ? 'APPROVED' : 'PENDING_APPROVAL';
      }
      await tx.tripExpense.create({ data: { id, tripId: trip.id, kind: dto.kind, amount: Money.of(dto.amount).round().toString(), notes: dto.notes, status, attachmentId, occurredAt: dto.occurredAt ? new Date(dto.occurredAt) : clock.now(), createdBy: actor.userId } });
      await this.audit.record(tx, actor, { action: 'EXPENSE', entity: 'distribution.trip', entityId: trip.id, after: { docNo: trip.docNo, kind: dto.kind, amount: dto.amount, status, via } });
    });
  }

  /** Approval outcome for an expense at/above the limit (handler; idempotent). Rejected → the driver's own cost. */
  async expenseDecided(tx: Tx, expenseId: string, approved: boolean): Promise<void> {
    await tx.tripExpense.updateMany({ where: { id: expenseId, status: 'PENDING_APPROVAL' }, data: { status: approved ? 'APPROVED' : 'REJECTED' } });
  }

  // ── Return (D9) ──
  markReturned(actor: Actor, id: string, dto: { kmEnd: number | null }, via: Via): Promise<TripDto> {
    return this.prisma
      .tx(
        async (tx) => {
          const { trip, op } = await this.lock(tx, actor, id, via);
          assertTripAction(trip.status as TripStatus, 'return');
          if (dto.kmEnd !== null && trip.kmStart !== null && dto.kmEnd < trip.kmStart) throw new DomainError('DST_KM_INVALID', `Km akhir harus ≥ km awal (${trip.kmStart})`);
          for (const s of trip.stops.filter((x) => x.status === 'PENDING')) {
            // Not visited: a delivery comes back whole (rejected, no invoice).
            if (s.kind === 'DELIVERY') {
              const brief = (await this.scope.sales.deliveryBriefs(tx, actor.companyId, { ids: [s.docId] }))[0]!;
              await this.scope.sales.confirmDelivery(tx, op, s.docId, { receiverName: 'Tidak dikunjungi', notes: 'Tidak dikunjungi', lines: brief.lines.map((l) => ({ deliveryLineId: l.id, qtyAccepted: '0' })) });
            }
            await tx.tripStop.update({ where: { id: s.id }, data: { status: 'FAILED', reason: 'Tidak dikunjungi', confirmedVia: via, confirmedBy: actor.userId, confirmedAt: clock.now() } });
          }
          // DST-R06: what customers did not accept goes back to STAGING now that the truck is home.
          for (const s of [...trip.stops].filter((x) => x.kind === 'DELIVERY').sort((a, b) => a.docId.localeCompare(b.docId))) await this.scope.sales.returnToWarehouse(tx, op, s.docId);
          await tx.trip.update({ where: { id }, data: { status: 'RETURNED', returnedAt: clock.now(), kmEnd: dto.kmEnd, version: { increment: 1 } } });
          await this.audit.record(tx, actor, { action: 'RETURN', entity: 'distribution.trip', entityId: id, after: { docNo: trip.docNo, via, kmEnd: dto.kmEnd } });
        },
        { timeoutMs: 120_000 },
      )
      .then(() => this.get(actor, id, via));
  }

  // ── Settlement (D9, DST-R11, ADR-024) ──
  settle(actor: Actor, id: string, dto: { cashAccountId: string; settleDate: string; actualDeposit: string; reason: string | null }): Promise<TripDto> {
    return this.prisma
      .tx(
        async (tx) => {
          const { trip } = await this.lock(tx, actor, id, 'DISPATCHER');
          assertTripAction(trip.status as TripStatus, 'settle');
          await this.scope.accounting.assertPeriodOpen(tx, actor.companyId, dto.settleDate);
          const collections = await tx.tripCollection.findMany({ where: { tripId: id } });
          const pos = cashPosition({ cashAdvance: trip.cashAdvance.toString(), expenses: trip.expenses.map((e) => ({ amount: e.amount.toString(), status: e.status as ExpenseStatus })), collections: collections.map((c) => ({ method: c.method, amount: c.amount.toString() })) });
          const result = settle(pos, dto.actualDeposit, dto.reason);
          const office = await this.scope.accounting.cashAccount(tx, actor.companyId, dto.cashAccountId);
          if (!office.isActive || (office.kind !== 'CASH' && office.kind !== 'BANK')) throw new DomainError('DST_CASH_ACCOUNT_INVALID', 'Pilih rekening kas/bank kantor yang aktif');
          const driver = (await this.scope.org.employees(tx, actor.companyId, [trip.driverId])).get(trip.driverId)!;
          const kas = trip.driverCashAccountId ? await this.scope.accounting.cashAccount(tx, actor.companyId, trip.driverCashAccountId) : await this.scope.accounting.driverAccount(tx, actor.companyId, { id: driver.id, name: driver.name }, trip.branchId);
          const sid = uuidv7();
          const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'STL', branchId: trip.branchId, date: toDate(dto.settleDate) });
          const actual = Money.of(dto.actualDeposit).round();
          const b = trip.branchId;
          const lines: JournalDraft['lines'] = [];
          for (const [kind, key] of Object.entries(EXPENSE_KEYS)) {
            const sum = Money.sum(trip.expenses.filter((e) => e.kind === kind && e.status === 'APPROVED').map((e) => Money.of(e.amount.toString())));
            if (sum.greaterThan(0)) lines.push({ key, branchId: b, debit: sum.toString(), credit: '0.00', memo: `Biaya ${trip.docNo}` });
          }
          if (actual.greaterThan(0)) lines.push({ accountId: office.accountId, branchId: office.branchId, debit: actual.toString(), credit: '0.00', memo: `Setoran ${driver.name}` });
          if (Money.of(result.shortage).greaterThan(0)) lines.push({ key: 'EMPLOYEE_RECEIVABLE', branchId: b, debit: result.shortage, credit: '0.00', memo: `${driver.name}: ${dto.reason ?? ''}`.trim() });
          if (Money.of(result.excess).greaterThan(0)) lines.push({ key: 'OTHER_INCOME', branchId: b, debit: '0.00', credit: result.excess, memo: dto.reason });
          if (Money.of(result.reimburse).greaterThan(0)) lines.push({ accountId: office.accountId, branchId: office.branchId, debit: '0.00', credit: result.reimburse, memo: `Penggantian biaya ${driver.name}` });
          // Everything the driver held for this trip leaves his Kas Sopir: advance + cash collected.
          const held = Money.of(pos.cashAdvance).plus(pos.cashCollected);
          if (held.greaterThan(0)) lines.push({ accountId: kas.accountId, branchId: kas.branchId, debit: '0.00', credit: held.toString() });
          const j = lines.length ? await this.scope.accounting.postDocument(tx, actor.companyId, { date: dto.settleDate, sourceType: 'TRIP_SETTLEMENT', sourceId: sid, sourceNo: docNo, description: `Tutup trip ${trip.docNo} — ${driver.name}`, lines }, actor.userId) : null;
          await tx.tripSettlement.create({
            data: { id: sid, companyId: actor.companyId, tripId: id, docNo, settleDate: toDate(dto.settleDate), cashAdvance: pos.cashAdvance, expenseApproved: pos.expenseApproved, expenseRejected: pos.expenseRejected, cashCollected: pos.cashCollected, giroCollected: pos.giroCollected, expectedDeposit: pos.expectedDeposit, actualDeposit: actual.toString(), difference: result.difference, reason: dto.reason, cashAccountId: office.id, journalId: j?.id ?? null, settledBy: actor.userId },
          });
          await tx.trip.update({ where: { id }, data: { status: 'SETTLED', settledAt: clock.now(), version: { increment: 1 } } });
          await this.event(tx, actor, DistributionEvents.TripSettled, trip, { settlementNo: docNo, expectedDeposit: pos.expectedDeposit, actualDeposit: actual.toString(), difference: result.difference });
          await this.audit.record(tx, actor, { action: 'SETTLE', entity: 'distribution.trip', entityId: id, after: { docNo: trip.docNo, settlement: docNo, expected: pos.expectedDeposit, actual: actual.toString(), difference: result.difference, reason: dto.reason } });
        },
        { timeoutMs: 60_000 },
      )
      .then(() => this.get(actor, id, 'DISPATCHER'));
  }

  private async event(tx: Tx, actor: Actor, type: string, trip: TripRow, extra: Record<string, string | number>) {
    await this.outbox.add(tx, makeEvent<TripEventPayload>(actor, { type, branchId: trip.branchId, aggregate: { type: 'Trip', id: trip.id, documentNo: trip.docNo }, summary: extra, payload: { tripId: trip.id, docNo: trip.docNo, branchId: trip.branchId, vehicleId: trip.vehicleId, driverId: trip.driverId, date: dateOnly(trip.tripDate) } }));
  }

  // ── Idempotent field actions (ADR-023, DST-R09) ──
  private async runOp(actor: Actor, tripId: string, kind: OfflineOpKind, meta: OpMeta, via: Via, payload: Record<string, unknown>, fn: (tx: Tx, trip: TripRow, op: Actor) => Promise<void>): Promise<OfflineOpResult> {
    const replay = async (): Promise<OfflineOpResult | null> => {
      const prior = await this.prisma.offlineOp.findUnique({ where: { clientOpId: meta.clientOpId } });
      if (!prior) return null;
      // An id belongs to one trip & user: nobody can replay (or probe) someone else's action.
      if (prior.tripId !== tripId || prior.userId !== actor.userId || prior.companyId !== actor.companyId) throw new DomainError('DST_OP_ID_MISMATCH', 'clientOpId sudah dipakai untuk aksi lain');
      if (prior.status === 'CONFLICT') throw new DomainError('DST_OP_CONFLICT', prior.error ?? 'Aksi ini bentrok dengan data di server — hubungi Dispatcher');
      return { clientOpId: meta.clientOpId, status: 'APPLIED', replayed: true, trip: await this.get(actor, tripId, via), message: null };
    };
    const done = await replay();
    if (done) return done;
    const occurredAt = meta.occurredAt ? new Date(meta.occurredAt) : clock.now();
    const row = { clientOpId: meta.clientOpId, companyId: actor.companyId, tripId, userId: actor.userId, kind, payload: payload as Prisma.InputJsonValue, occurredAt };
    let authorised = false;
    try {
      await this.prisma.tx(
        async (tx) => {
          const { trip, op } = await this.lock(tx, actor, tripId, via);
          authorised = true;
          await tx.offlineOp.create({ data: { ...row, status: 'APPLIED' } });
          await fn(tx, trip, op);
        },
        { timeoutMs: 60_000 },
      );
    } catch (e) {
      // The same id arrived twice at once: the other request won — answer like a replay.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const r = await replay();
        if (r) return r;
      }
      // A business conflict (drop already confirmed, trip closed) is kept for the Dispatcher's "Perlu dicek".
      if (authorised && e instanceof DomainError && e.code.includes('_CONFLICT')) {
        await this.prisma.offlineOp.create({ data: { ...row, status: 'CONFLICT', error: e.message.slice(0, 300) } }).catch(() => undefined);
      }
      throw e;
    }
    return { clientOpId: meta.clientOpId, status: 'APPLIED', replayed: false, trip: await this.get(actor, tripId, via), message: null };
  }

  async conflicts(actor: Actor): Promise<OfflineConflictDto[]> {
    const whIds = await this.scope.warehouseIds(this.prisma, actor);
    const rows = await this.prisma.offlineOp.findMany({ where: { companyId: actor.companyId, status: 'CONFLICT', resolvedAt: null }, orderBy: { receivedAt: 'desc' }, take: 200 });
    const trips = await this.prisma.trip.findMany({ where: { id: { in: rows.map((r) => r.tripId) }, warehouseId: { in: whIds } }, select: { id: true, docNo: true, stops: { select: { id: true, docNo: true, partnerName: true } } } });
    const names = await this.scope.names(this.prisma, actor.companyId, rows.map((r) => r.userId));
    return rows
      .filter((r) => trips.some((t) => t.id === r.tripId))
      .map((r) => {
        const t = trips.find((x) => x.id === r.tripId)!;
        const p = r.payload as { stopId?: string; amount?: string; kind?: string };
        const stop = t.stops.find((s) => s.id === p.stopId);
        const summary = r.kind === 'EXPENSE' ? `Biaya ${p.kind ?? ''} ${p.amount ? Money.of(p.amount).format() : ''}`.trim() : `${r.kind === 'COLLECTION' ? `Tagihan ${p.amount ? Money.of(p.amount).format() : ''}` : 'Konfirmasi'} — ${stop ? `${stop.docNo} ${stop.partnerName}` : 'drop'}`;
        return { clientOpId: r.clientOpId, kind: r.kind as OfflineOpKind, trip: { id: t.id, docNo: t.docNo }, user: names.get(r.userId) ?? '?', error: r.error, occurredAt: r.occurredAt.toISOString(), receivedAt: r.receivedAt.toISOString(), summary, resolved: false };
      });
  }

  async resolveConflict(actor: Actor, clientOpId: string): Promise<void> {
    await this.prisma.tx(async (tx) => {
      const r = await tx.offlineOp.findFirst({ where: { clientOpId, companyId: actor.companyId, status: 'CONFLICT' } });
      if (!r) throw new DomainError('DST_OP_NOT_FOUND', 'Aksi tidak ditemukan');
      await this.lock(tx, actor, r.tripId, 'DISPATCHER');
      await tx.offlineOp.update({ where: { clientOpId }, data: { resolvedAt: clock.now(), resolvedBy: actor.userId } });
      await this.audit.record(tx, actor, { action: 'RESOLVE_CONFLICT', entity: 'distribution.offline_op', entityId: clientOpId, after: { kind: r.kind, error: r.error } });
    });
  }

  // ── Queries ──
  async list(actor: Actor, q: DistListQuery & { toSettle?: boolean }): Promise<Paginated<TripSummaryDto>> {
    const whIds = await this.scope.warehouseIds(this.prisma, actor, q.warehouseId);
    const where: Prisma.TripWhereInput = {
      companyId: actor.companyId,
      warehouseId: { in: whIds },
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { docNo: { contains: q.q, mode: 'insensitive' } } : {}),
      ...(q.from || q.to ? { tripDate: { ...(q.from ? { gte: toDate(q.from) } : {}), ...(q.to ? { lte: toDate(q.to) } : {}) } } : {}),
    };
    const total = await this.prisma.trip.count({ where });
    const rows = await this.prisma.trip.findMany({ where, orderBy: [{ tripDate: 'desc' }, { docNo: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { stops: true, expenses: true } });
    return { data: await this.view.summaries(this.prisma, actor, rows), meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  get(actor: Actor, id: string, via: Via = 'DISPATCHER'): Promise<TripDto> {
    return this.load(this.prisma, actor, id, via);
  }

  private async load(db: Db, actor: Actor, id: string, via: Via = 'DISPATCHER'): Promise<TripDto> {
    const r = await db.trip.findFirst({ where: { id, companyId: actor.companyId }, include: { stops: true, expenses: true } });
    if (!r) throw new DomainError('DST_TRIP_NOT_FOUND', 'Trip tidak ditemukan');
    await this.access(db, actor, r, via);
    return this.view.dto(db, actor, r);
  }

  /** D10: the driver's own trips that still need him — planned (today or earlier), on the road, back but not closed. */
  async driverTrips(actor: Actor): Promise<TripDto[]> {
    const me = await this.scope.driverOf(this.prisma, actor);
    const tomorrow = new Date(Date.parse(`${jakartaToday()}T00:00:00Z`) + 86_400_000);
    const rows = await this.prisma.trip.findMany({
      where: { companyId: actor.companyId, driverId: me.id, OR: [{ status: 'PLANNED', tripDate: { lte: tomorrow } }, { status: { in: ['DEPARTED', 'RETURNED'] } }] },
      orderBy: [{ tripDate: 'asc' }, { docNo: 'asc' }],
      include: { stops: true, expenses: true },
      take: 10,
    });
    return this.view.dtos(this.prisma, actor, rows);
  }

  /** Proof images are served only to people who may see the trip (spec m6 Keamanan). */
  async attachment(actor: Actor, id: string, via: Via): Promise<{ mime: string; data: Uint8Array }> {
    const a = await this.prisma.tripAttachment.findFirst({ where: { id, companyId: actor.companyId } });
    if (!a) throw new DomainError('DST_ATTACHMENT_NOT_FOUND', 'Lampiran tidak ditemukan');
    const trip = await this.prisma.trip.findUniqueOrThrow({ where: { id: a.tripId }, select: { driverId: true, branchId: true, warehouseId: true } });
    await this.access(this.prisma, actor, trip, via);
    return { mime: a.mime, data: a.data };
  }
}
