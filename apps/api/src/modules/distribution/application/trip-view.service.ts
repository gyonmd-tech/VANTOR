import { Injectable } from '@nestjs/common';
import { Money } from '@vantor/domain-kit';
import type { ExpenseKind, ExpenseStatus, StopKind, StopStatus, TripCandidateDto, TripDto, TripStatus, TripStopDto, TripSummaryDto } from '@vantor/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { cashPosition, lineLoad, loadCheck, sumLoad } from '../domain/distribution.js';
import { DistributionScope, type Db, dateOnly, ref } from './support.js';

export type TripRow = Prisma.TripGetPayload<{ include: { stops: true; expenses: true } }>;
type Load = { cartons: string; kg: string };
type DocLine = { productId: string; uomCode: string; factor: string; qty: string };
/** What a document looks like as a trip stop, whatever module owns it. */
export type StopDoc = {
  kind: StopKind;
  docId: string;
  docNo: string;
  status: string;
  warehouseId: string;
  partnerId: string | null;
  partnerName: string;
  address: string | null;
  phone: string | null;
  date: string;
  cod: boolean;
  lines: DocLine[];
  /** DELIVERY extras. */
  delivery?: { pickedAt: Date | null; tripId: string | null; invoiceId: string | null; vatRate: string; pricesIncludeVat: boolean; lines: { id: string; productId: string; uomCode: string; factor: string; qty: string; qtyAccepted: string; netPrice: string; isBonus: boolean }[] };
  note: string | null;
};

/** Read side of trips: resolves stop documents through their owners' facades and builds the DTOs. */
@Injectable()
export class TripViewService {
  constructor(private readonly scope: DistributionScope) {}

  /** Stop documents by kind & id, or (with `warehouseId`) everything that could go on a trip from a warehouse. */
  async docs(db: Db, companyId: string, filter: { refs: { kind: StopKind; docId: string }[] } | { warehouseId: string }): Promise<StopDoc[]> {
    const idsOf = (k: StopKind) => ('refs' in filter ? filter.refs.filter((r) => r.kind === k).map((r) => r.docId) : null);
    const skip = (k: StopKind) => 'refs' in filter && idsOf(k)!.length === 0;
    const wh = 'warehouseId' in filter ? filter.warehouseId : undefined;
    const dels = skip('DELIVERY') ? [] : await this.scope.sales.deliveryBriefs(db, companyId, wh ? { warehouseId: wh, state: 'READY' } : { ids: idsOf('DELIVERY')! });
    const trfs = skip('TRANSFER') ? [] : await this.scope.inventory.transferBriefs(db, companyId, wh ? { fromWarehouseId: wh } : { ids: idsOf('TRANSFER')! });
    const rets = skip('RETURN_PICKUP') ? [] : await this.scope.sales.returnBriefs(db, companyId, wh ? { warehouseId: wh } : { ids: idsOf('RETURN_PICKUP')! });
    const pos = skip('PO_PICKUP') ? [] : await this.scope.purchasing.pickupOrders(db, companyId, wh ? { warehouseId: wh } : { ids: idsOf('PO_PICKUP')! });

    const partners = await this.scope.partners.customers(db, companyId, [...dels.map((d) => d.customerId), ...rets.map((r) => r.customerId), ...pos.map((p) => p.supplierId)]);
    const whs = await this.scope.org.warehouses(db, companyId, trfs.map((t) => t.toWarehouseId));
    const branches = await this.scope.org.branchContacts(db, companyId, [...whs.values()].map((w) => w.branchId));
    const partner = (id: string) => {
      const p = partners.get(id);
      return { partnerId: id, partnerName: p ? p.name : '?', address: p?.address ?? null, phone: p?.phone ?? null, cod: p?.cod ?? false };
    };
    return [
      ...dels.map((d): StopDoc => ({ kind: 'DELIVERY', docId: d.id, docNo: d.docNo, status: d.status, warehouseId: d.warehouseId, ...partner(d.customerId), date: d.deliveryDate, lines: d.lines, delivery: { pickedAt: d.pickedAt, tripId: d.tripId, invoiceId: d.invoiceId, vatRate: d.vatRate, pricesIncludeVat: d.pricesIncludeVat, lines: d.lines }, note: d.order.docNo })),
      ...trfs.map((t): StopDoc => {
        const w = whs.get(t.toWarehouseId);
        const b = w ? branches.get(w.branchId) : undefined;
        return { kind: 'TRANSFER', docId: t.id, docNo: t.docNo, status: t.status, warehouseId: t.fromWarehouseId, partnerId: null, partnerName: b ? `${b.name} (${w!.code})` : (w?.name ?? '?'), address: b?.address ?? null, phone: b?.phone ?? null, date: dateOnly(t.createdAt), cod: false, lines: t.lines, note: 'Transfer stok ke toko' };
      }),
      ...rets.map((r): StopDoc => ({ kind: 'RETURN_PICKUP', docId: r.id, docNo: r.docNo, status: r.status, warehouseId: r.warehouseId, ...partner(r.customerId), cod: false, date: dateOnly(r.createdAt), lines: r.lines, note: 'Jemput barang retur' })),
      ...pos.map((p): StopDoc => ({ kind: 'PO_PICKUP', docId: p.id, docNo: p.docNo, status: p.pickupByFleet ? p.status : 'NOT_PICKUP', warehouseId: p.warehouseId, ...partner(p.supplierId), cod: false, date: p.orderDate, lines: p.lines, note: 'Jemput barang pembelian' })),
    ];
  }

  private async loads(db: Db, companyId: string, docs: StopDoc[]): Promise<Map<string, Load>> {
    const productIds = docs.flatMap((d) => d.lines.map((l) => l.productId));
    const prods = await this.scope.products.byIds(db, companyId, productIds);
    const weights = await this.scope.products.weights(db, companyId, productIds);
    return new Map(docs.map((d) => [`${d.kind}:${d.docId}`, sumLoad(d.lines.map((l) => lineLoad({ qty: l.qty, factor: l.factor, isBaseUom: l.uomCode === prods.get(l.productId)?.baseUom, weightKg: weights.get(l.productId) ?? '0' })))]));
  }

  async candidates(db: Db, actor: Actor, warehouseId: string, exceptTripId?: string): Promise<TripCandidateDto[]> {
    const docs = await this.docs(db, actor.companyId, { warehouseId });
    const taken = await db.tripStop.findMany({ where: { docId: { in: docs.map((d) => d.docId) }, trip: { status: { in: ['PLANNED', 'DEPARTED'] }, ...(exceptTripId ? { id: { not: exceptTripId } } : {}) } }, select: { kind: true, docId: true } });
    const busy = new Set(taken.map((t) => `${t.kind}:${t.docId}`));
    const free = docs.filter((d) => !busy.has(`${d.kind}:${d.docId}`));
    const loads = await this.loads(db, actor.companyId, free);
    return free.map((d) => ({ kind: d.kind, docId: d.docId, docNo: d.docNo, partnerName: d.partnerName, address: d.address, date: d.date, cod: d.cod, note: d.note, ...loads.get(`${d.kind}:${d.docId}`)! }));
  }

  async summaries(db: Db, actor: Actor, rows: TripRow[]): Promise<TripSummaryDto[]> {
    return (await this.build(db, actor, rows, false)).map(({ stops, expenses, collections, settlement, cash, ...rest }) => {
      void expenses;
      void collections;
      void settlement;
      return { ...rest, stopCount: stops.length, doneCount: stops.filter((s) => s.status !== 'PENDING').length, expectedDeposit: cash.expectedDeposit };
    });
  }

  async dto(db: Db, actor: Actor, row: TripRow): Promise<TripDto> {
    return (await this.build(db, actor, [row], true))[0]!;
  }

  dtos(db: Db, actor: Actor, rows: TripRow[]): Promise<TripDto[]> {
    return this.build(db, actor, rows, true);
  }

  private async build(db: Db, actor: Actor, rows: TripRow[], full: boolean): Promise<TripDto[]> {
    if (rows.length === 0) return [];
    const companyId = actor.companyId;
    const tripIds = rows.map((r) => r.id);
    const allStops = rows.flatMap((r) => r.stops);
    const docs = await this.docs(db, companyId, { refs: allStops.map((s) => ({ kind: s.kind as StopKind, docId: s.docId })) });
    const docOf = new Map(docs.map((d) => [`${d.kind}:${d.docId}`, d]));
    const loads = await this.loads(db, companyId, docs);
    const prods = await this.scope.products.byIds(db, companyId, docs.flatMap((d) => d.lines.map((l) => l.productId)));
    const whs = await this.scope.org.warehouses(db, companyId, rows.map((r) => r.warehouseId));
    const vehicles = await this.scope.org.vehicles(db, companyId, rows.map((r) => r.vehicleId));
    const crew = await this.scope.org.employees(db, companyId, rows.flatMap((r) => [r.driverId, r.helperId]));
    const names = await this.scope.names(db, companyId, [...rows.map((r) => r.createdBy), ...rows.flatMap((r) => r.expenses.map((e) => e.createdBy))]);
    const collections = await db.tripCollection.findMany({ where: { tripId: { in: tripIds } }, orderBy: { createdAt: 'asc' } });
    const settlements = await db.tripSettlement.findMany({ where: { tripId: { in: tripIds } } });
    const cashIds = [...rows.map((r) => r.advanceAccountId), ...settlements.map((s) => s.cashAccountId)].filter((x): x is string => !!x);
    const cashAccounts = new Map<string, { id: string; code: string; name: string }>();
    for (const id of [...new Set(cashIds)]) cashAccounts.set(id, await this.scope.accounting.cashAccount(db, companyId, id));
    const settlers = await this.scope.names(db, companyId, settlements.map((s) => s.settledBy));
    const invoices = full ? await this.scope.sales.invoices(db, allStops.map((s) => s.invoiceId).filter((x): x is string => !!x)) : new Map();
    const customers = await this.scope.partners.customers(db, companyId, collections.map((c) => c.customerId));
    const deliveryCustomers = allStops.filter((s) => s.kind === 'DELIVERY' && s.partnerId).map((s) => s.partnerId!);
    const open = full ? await this.scope.sales.openInvoices(db, companyId, deliveryCustomers) : new Map();
    const atts = full ? await db.tripAttachment.findMany({ where: { tripId: { in: tripIds }, stopId: { not: null } }, select: { id: true, kind: true, stopId: true } }) : [];

    return rows.map((r) => {
      const stops: TripStopDto[] = [...r.stops]
        .sort((a, b) => a.seq - b.seq)
        .map((s) => {
          const key = `${s.kind}:${s.docId}`;
          const d = docOf.get(key);
          const label = (pid: string) => prods.get(pid)?.name ?? '?';
          return {
            id: s.id,
            seq: s.seq,
            kind: s.kind as StopKind,
            docId: s.docId,
            docNo: s.docNo,
            partnerName: s.partnerName,
            address: s.address,
            phone: s.phone,
            status: s.status as StopStatus,
            reason: s.reason,
            receiverName: s.receiverName,
            confirmedVia: s.confirmedVia as TripStopDto['confirmedVia'],
            confirmedAt: s.confirmedAt?.toISOString() ?? null,
            gps: s.gpsLat !== null && s.gpsLng !== null ? { lat: s.gpsLat.toString(), lng: s.gpsLng.toString(), accuracy: s.gpsAccuracy } : null,
            cod: d?.cod ?? false,
            vat: d?.delivery ? { rate: d.delivery.vatRate, pricesIncludeVat: d.delivery.pricesIncludeVat } : null,
            lines: (d?.delivery?.lines ?? []).map((l) => ({ deliveryLineId: l.id, product: ref(prods.get(l.productId), l.productId), uomCode: l.uomCode, qty: l.qty, qtyAccepted: l.qtyAccepted, netPrice: l.netPrice, isBonus: l.isBonus })),
            items: d && !d.delivery ? d.lines.map((l) => ({ label: label(l.productId), qty: l.qty, uom: l.uomCode })) : [],
            pickedUp: (s.pickedUp as { label: string; qty: string }[] | null) ?? null,
            invoice: s.invoiceId ? (invoices.get(s.invoiceId) ?? null) : null,
            openInvoices: s.kind === 'DELIVERY' && s.partnerId ? (open.get(s.partnerId) ?? []) : [],
            attachments: atts.filter((a) => a.stopId === s.id).map((a) => ({ id: a.id, kind: a.kind as 'PHOTO' | 'SIGNATURE' | 'RECEIPT' })),
            load: loads.get(key) ?? { cartons: '0.00', kg: '0.00' },
          };
        });
      // Outbound goods fill the truck when it leaves; pickups load after drops (DST-R05 is a warning only).
      const load = sumLoad(stops.filter((s) => s.kind === 'DELIVERY' || s.kind === 'TRANSFER').map((s) => s.load));
      const v = vehicles.get(r.vehicleId);
      const driver = crew.get(r.driverId);
      const helper = r.helperId ? crew.get(r.helperId) : undefined;
      const mine = collections.filter((c) => c.tripId === r.id);
      const cash = cashPosition({ cashAdvance: r.cashAdvance.toString(), expenses: r.expenses.map((e) => ({ amount: e.amount.toString(), status: e.status as ExpenseStatus })), collections: mine.map((c) => ({ method: c.method, amount: c.amount.toString() })) });
      const st = settlements.find((s) => s.tripId === r.id);
      return {
        id: r.id,
        docNo: r.docNo,
        status: r.status as TripStatus,
        tripDate: dateOnly(r.tripDate),
        warehouse: ref(whs.get(r.warehouseId), r.warehouseId),
        vehicle: v ? { id: v.id, code: v.code, plateNo: v.plateNo, capacityCartons: v.capacityCartons, capacityKg: v.capacityKg } : { id: r.vehicleId, code: '?', plateNo: '?', capacityCartons: '0.00', capacityKg: '0.00' },
        driver: { id: r.driverId, name: driver?.name ?? '?', phone: driver?.phone ?? null, hasLogin: !!driver?.userId },
        helper: helper ? { id: helper.id, name: helper.name } : null,
        cashAdvance: r.cashAdvance.toFixed(2),
        advanceAccount: r.advanceAccountId ? ref(cashAccounts.get(r.advanceAccountId), r.advanceAccountId) : null,
        kmStart: r.kmStart,
        kmEnd: r.kmEnd,
        notes: r.notes,
        departedAt: r.departedAt?.toISOString() ?? null,
        returnedAt: r.returnedAt?.toISOString() ?? null,
        settledAt: r.settledAt?.toISOString() ?? null,
        version: r.version,
        createdBy: names.get(r.createdBy) ?? '?',
        load: { ...load, ...loadCheck(load, { cartons: v?.capacityCartons ?? '0', kg: v?.capacityKg ?? '0' }) },
        stops,
        expenses: [...r.expenses]
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .map((e) => ({ id: e.id, kind: e.kind as ExpenseKind, amount: e.amount.toFixed(2), notes: e.notes, status: e.status as ExpenseStatus, attachmentId: e.attachmentId, occurredAt: e.occurredAt.toISOString(), createdBy: names.get(e.createdBy) ?? '?' })),
        collections: mine.map((c) => ({ id: c.id, stopId: c.stopId, receiptNo: c.receiptNo, customer: ref(customers.get(c.customerId), c.customerId), method: c.method as 'CASH' | 'GIRO', amount: c.amount.toFixed(2), isCod: c.isCod })),
        cash,
        settlement: st
          ? {
              id: st.id,
              docNo: st.docNo,
              settleDate: dateOnly(st.settleDate),
              cashAdvance: st.cashAdvance.toFixed(2),
              expenseApproved: st.expenseApproved.toFixed(2),
              expensePending: '0.00',
              expenseRejected: st.expenseRejected.toFixed(2),
              cashCollected: st.cashCollected.toFixed(2),
              giroCollected: st.giroCollected.toFixed(2),
              expectedDeposit: st.expectedDeposit.toFixed(2),
              actualDeposit: st.actualDeposit.toFixed(2),
              difference: Money.of(st.difference.toString()).toString(),
              reason: st.reason,
              cashAccount: ref(cashAccounts.get(st.cashAccountId), st.cashAccountId),
              settledBy: settlers.get(st.settledBy) ?? '?',
            }
          : null,
      };
    });
  }
}
