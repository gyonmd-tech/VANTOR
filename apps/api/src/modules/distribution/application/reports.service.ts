import { Injectable } from '@nestjs/common';
import { Money } from '@vantor/domain-kit';
import type { DeliveryPerformanceDto, DeliveryPerformanceRow, DistReportQuery, DistributionSummaryDto, FleetUtilizationRow, TripExpenseReportRow } from '@vantor/contracts';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { AccountingFacade } from '../../accounting/public/accounting.facade.js';
import { DistributionScope, dateOnly, jakartaToday, toDate } from './support.js';
import { TripViewService } from './trip-view.service.js';

type Tally = { label: string; full: number; partial: number; failed: number };

/** Reports & the dashboard strip (spec m6 D11). */
@Injectable()
export class DistributionReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: DistributionScope,
    private readonly view: TripViewService,
    private readonly accounting: AccountingFacade,
  ) {}

  private async trips(actor: Actor, q: DistReportQuery) {
    const whIds = await this.scope.warehouseIds(this.prisma, actor);
    return this.prisma.trip.findMany({
      where: { companyId: actor.companyId, warehouseId: { in: whIds }, status: { in: ['DEPARTED', 'RETURNED', 'SETTLED'] }, tripDate: { gte: toDate(q.from), lte: toDate(q.to) } },
      include: { stops: true, expenses: true },
      orderBy: [{ tripDate: 'asc' }, { docNo: 'asc' }],
    });
  }

  /** Ketepatan kirim: customer drops delivered in full / in part / failed (rejected or not visited). */
  async deliveryPerformance(actor: Actor, q: DistReportQuery): Promise<DeliveryPerformanceDto> {
    const trips = await this.trips(actor, q);
    const crew = await this.scope.org.employees(this.prisma, actor.companyId, trips.map((t) => t.driverId));
    const byCustomer = new Map<string, Tally>();
    const byDriver = new Map<string, Tally>();
    const add = (m: Map<string, Tally>, key: string, label: string, status: string) => {
      const t = m.get(key) ?? { label, full: 0, partial: 0, failed: 0 };
      if (status === 'DONE') t.full++;
      else if (status === 'PARTIAL') t.partial++;
      else t.failed++;
      m.set(key, t);
    };
    for (const t of trips) {
      for (const s of t.stops.filter((x) => x.kind === 'DELIVERY' && x.status !== 'PENDING')) {
        add(byCustomer, s.partnerId ?? s.partnerName, s.partnerName, s.status);
        add(byDriver, t.driverId, crew.get(t.driverId)?.name ?? '?', s.status);
      }
    }
    const rows = (m: Map<string, Tally>): DeliveryPerformanceRow[] =>
      [...m.entries()]
        .map(([key, t]) => {
          const total = t.full + t.partial + t.failed;
          return { key, label: t.label, full: t.full, partial: t.partial, failed: t.failed, total, onTimePct: total ? Math.round((t.full / total) * 100) : 0 };
        })
        .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
    const c = rows(byCustomer);
    const sum = (k: 'full' | 'partial' | 'failed' | 'total') => c.reduce((s, r) => s + r[k], 0);
    return { byCustomer: c, byDriver: rows(byDriver), totals: { full: sum('full'), partial: sum('partial'), failed: sum('failed'), total: sum('total') } };
  }

  /** Utilisasi armada: trips, km and how full the truck left (cartons vs capacity, else kg). */
  async fleetUtilization(actor: Actor, q: DistReportQuery): Promise<FleetUtilizationRow[]> {
    const trips = await this.trips(actor, q);
    const sums = await this.view.summaries(this.prisma, actor, trips);
    const by = new Map<string, FleetUtilizationRow & { pct: number[] }>();
    for (const [i, t] of trips.entries()) {
      const s = sums[i]!;
      const row = by.get(t.vehicleId) ?? { vehicle: { id: s.vehicle.id, code: s.vehicle.code, plateNo: s.vehicle.plateNo }, trips: 0, km: 0, avgLoadPct: 0, expense: '0.00', pct: [] };
      row.trips++;
      if (t.kmStart !== null && t.kmEnd !== null) row.km += Math.max(0, t.kmEnd - t.kmStart);
      const capC = Number(s.vehicle.capacityCartons);
      const capK = Number(s.vehicle.capacityKg);
      if (capC > 0 && Number(s.load.cartons) > 0) row.pct.push((Number(s.load.cartons) / capC) * 100);
      else if (capK > 0 && Number(s.load.kg) > 0) row.pct.push((Number(s.load.kg) / capK) * 100);
      row.expense = Money.of(row.expense).plus(Money.sum(t.expenses.filter((e) => e.status === 'APPROVED').map((e) => Money.of(e.amount.toString())))).toString();
      by.set(t.vehicleId, row);
    }
    return [...by.values()].map(({ pct, ...r }) => ({ ...r, avgLoadPct: pct.length ? Math.round(pct.reduce((a, b) => a + b, 0) / pct.length) : 0 })).sort((a, b) => a.vehicle.code.localeCompare(b.vehicle.code));
  }

  /** Biaya per trip (approved only) with the settlement difference. */
  async expenses(actor: Actor, q: DistReportQuery): Promise<TripExpenseReportRow[]> {
    const trips = await this.trips(actor, q);
    const vehicles = await this.scope.org.vehicles(this.prisma, actor.companyId, trips.map((t) => t.vehicleId));
    const crew = await this.scope.org.employees(this.prisma, actor.companyId, trips.map((t) => t.driverId));
    const settlements = await this.prisma.tripSettlement.findMany({ where: { tripId: { in: trips.map((t) => t.id) } }, select: { tripId: true, difference: true } });
    return trips.map((t) => {
      const of = (k: string) => Money.sum(t.expenses.filter((e) => e.kind === k && e.status === 'APPROVED').map((e) => Money.of(e.amount.toString())));
      const [bbm, toll, other] = [of('BBM'), of('TOL_PARKIR'), of('LAINNYA')];
      const st = settlements.find((s) => s.tripId === t.id);
      return { trip: { id: t.id, docNo: t.docNo }, tripDate: dateOnly(t.tripDate), vehicle: vehicles.get(t.vehicleId)?.plateNo ?? '?', driver: crew.get(t.driverId)?.name ?? '?', bbm: bbm.toString(), toll: toll.toString(), other: other.toString(), total: bbm.plus(toll).plus(other).toString(), difference: st ? Money.of(st.difference.toString()).toString() : null };
    });
  }

  /** Strip on the Dispatcher / warehouse head dashboard. */
  async summary(actor: Actor): Promise<DistributionSummaryDto> {
    const whIds = await this.scope.warehouseIds(this.prisma, actor);
    const base = { companyId: actor.companyId, warehouseId: { in: whIds } };
    const trip = (status: string) => this.prisma.trip.count({ where: { ...base, status } });
    const ready = await Promise.all(whIds.map((id) => this.scope.sales.deliveryBriefs(this.prisma, actor.companyId, { warehouseId: id, state: 'READY' })));
    const tripIds = (await this.prisma.trip.findMany({ where: base, select: { id: true } })).map((t) => t.id);
    return {
      pickOpen: await this.prisma.pickList.count({ where: { ...base, status: { in: ['OPEN', 'PICKING'] } } }),
      readyToLoad: ready.reduce((s, r) => s + r.length, 0),
      tripsPlanned: await trip('PLANNED'),
      tripsOnRoad: await trip('DEPARTED'),
      tripsToSettle: await trip('RETURNED'),
      conflicts: await this.prisma.offlineOp.count({ where: { companyId: actor.companyId, status: 'CONFLICT', resolvedAt: null, tripId: { in: tripIds } } }),
      driverCash: Money.of(await this.accounting.driverCashBalance(this.prisma, actor.companyId, jakartaToday())).toString(),
    };
  }
}
