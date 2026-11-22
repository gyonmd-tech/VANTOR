import { Injectable, Logger } from '@nestjs/common';
import { HrOfficeFacade } from '../../hr/public/office.facade.js';
import { officeDayTag, type OfficeEvent, type OfficeEventKind, type OfficeReplayDaysDto, type OfficeReplayDto } from '@vantor/contracts';
import { DomainError } from '@vantor/domain-kit';
import { Prisma } from '../../../generated/prisma/client.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { OrganizationFacade } from '../../core/organization/public/organization.facade.js';

type Row = { id: string; at: Date; kind: OfficeEventKind; branch_code: string | null; doc_no: string | null; n: number | null; amount: Prisma.Decimal | null };

/** Kinds that belong to one store (the store the replay shows). */
const STORE_KINDS = new Set<OfficeEventKind>(['STORE_SALES_HOUR', 'SESSION_CLOSED']);

/**
 * Replay of one business day for the Kantor 3D (spec m9a O5): events from the dbt mart
 * `analytics.mart_office_timeline` (read-only, ADR-031) plus hourly KPI snapshots computed from
 * them, so the HUD figures move with the scene clock.
 */
@Injectable()
export class OfficeReplayService {
  private readonly log = new Logger('OfficeReplay');

  constructor(
    private readonly prisma: PrismaService,
    private readonly org: OrganizationFacade,
    private readonly hr: HrOfficeFacade,
  ) {}

  /** The day's share of staff on leave as an office event, when HRD is on and someone is away. */
  async staffOnLeave(companyId: string, date: string, at: string): Promise<OfficeEvent | null> {
    const pct = await this.hr.onLeavePct(companyId, date);
    // 0 % adds nothing (every scene starts with all desks filled); later changes arrive as events.
    return !pct ? null : { id: `leave-${date}`, kind: 'STAFF_ON_LEAVE', at, branchCode: null, docNo: null, n: pct, amount: null, kpi: null };
  }

  private async rows<T>(sql: Prisma.Sql): Promise<T[]> {
    try {
      return await this.prisma.$queryRaw<T[]>(sql);
    } catch (err) {
      this.log.warn(`replay query failed (dbt not run yet?): ${(err as Error).message}`);
      return [];
    }
  }

  private async refreshedAt(): Promise<string | null> {
    const [r] = await this.rows<{ t: Date | null }>(Prisma.sql`SELECT max(finished_at) AS t FROM analytics.refresh_log WHERE status = 'ok'`);
    return r?.t ? r.t.toISOString() : null;
  }

  /** Branches the viewer may see: code → { id, kind }. */
  private async branches(actor: Actor): Promise<Map<string, { id: string; name: string; kind: string }>> {
    const names = await this.org.branchSummary(this.prisma, actor.companyId, actor.branchIds);
    const kinds = new Map([...(await this.org.warehouses(this.prisma, actor.companyId)).values()].map((w) => [w.branchId, w.branchKind]));
    return new Map([...names.values()].map((b) => [b.code.toUpperCase(), { id: b.id, name: b.name, kind: kinds.get(b.id) ?? 'OTHER' }]));
  }

  async days(actor: Actor): Promise<OfficeReplayDaysDto> {
    const br = await this.branches(actor);
    const stores = [...br].filter(([, b]) => b.kind === 'STORE').map(([code, b]) => ({ id: b.id, code, name: b.name })).sort((a, b) => a.code.localeCompare(b.code));
    const codes = [...br.keys()];
    const rows = await this.rows<{ d: Date; receipts: bigint | number | null }>(Prisma.sql`
      SELECT event_date AS d, sum(n) FILTER (WHERE kind = 'STORE_SALES_HOUR' AND upper(branch_code) = ANY(${codes}::text[])) AS receipts
      FROM analytics.mart_office_timeline WHERE company_id = ${actor.companyId}::uuid
      GROUP BY event_date ORDER BY event_date`);
    return {
      refreshedAt: await this.refreshedAt(),
      stores,
      days: rows.map((r) => {
        const date = r.d.toISOString().slice(0, 10);
        return { date, receipts: Number(r.receipts ?? 0), tag: officeDayTag(date) };
      }),
    };
  }

  async replay(actor: Actor, date: string, storeId?: string): Promise<OfficeReplayDto> {
    const br = await this.branches(actor);
    const stores = [...br].filter(([, b]) => b.kind === 'STORE').sort(([a], [b]) => a.localeCompare(b));
    const store = storeId ? stores.find(([, b]) => b.id === storeId) : stores[0];
    if (storeId && !store) throw new DomainError('OFFICE_STORE_NOT_FOUND', 'Toko tidak ditemukan atau di luar akses Anda');
    const storeCode = store?.[0] ?? null;

    const rows = await this.rows<Row>(Prisma.sql`
      SELECT id, at, kind, branch_code, doc_no, n, amount FROM analytics.mart_office_timeline
      WHERE company_id = ${actor.companyId}::uuid AND event_date = ${date}::date ORDER BY at, id`);
    // OF-R02: rows of branches outside the viewer's access never leave the server.
    const visible = rows.filter((r) => !r.branch_code || br.has(r.branch_code.toUpperCase()));
    const ev = (r: Row): OfficeEvent => ({ id: r.id, kind: r.kind, at: r.at.toISOString(), branchCode: r.branch_code, docNo: r.doc_no, n: r.n === null ? null : Number(r.n), amount: r.amount === null ? null : r.amount.toFixed(2), kpi: null });
    const all = visible.map(ev);
    const shown = all.filter((e) => {
      if (STORE_KINDS.has(e.kind)) return e.branchCode === storeCode;
      if (e.kind === 'STOCK_BELOW_MIN') return e.branchCode === storeCode || br.get(e.branchCode?.toUpperCase() ?? '')?.kind !== 'STORE';
      return true;
    });
    const leave = await this.staffOnLeave(actor.companyId, date, new Date(`${date}T07:00:00+07:00`).toISOString());
    const events = [...shown, ...kpiSnapshots(date, all, br), ...(leave ? [leave] : [])].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
    return { date, storeCode, refreshedAt: await this.refreshedAt(), events };
  }
}

/**
 * Hourly HUD figures 07:00–21:00 WIB, cumulative over the day (company-wide, every visible store):
 * revenue = store sales + wholesale invoices, PO waiting = submitted − approved, trips, and the
 * warehouses' products below minimum. Pure — exported for tests.
 */
export function kpiSnapshots(date: string, events: OfficeEvent[], branches: Map<string, { kind: string }>): OfficeEvent[] {
  const out: OfficeEvent[] = [];
  const planned = events.filter((e) => e.kind === 'TRIP_DEPARTED').length;
  for (let h = 7; h <= 21; h++) {
    const at = new Date(`${date}T${String(h).padStart(2, '0')}:00:00+07:00`).toISOString();
    const upTo = events.filter((e) => e.at <= at || (e.kind === 'STORE_SALES_HOUR' && e.at < at));
    const sum = (k: OfficeEventKind) => upTo.filter((e) => e.kind === k).reduce((a, e) => a + Number(e.amount ?? 0), 0);
    const count = (k: OfficeEventKind) => upTo.filter((e) => e.kind === k).length;
    // A store hour counts once it is over (the 08:00 row holds 08:00–08:59).
    const done = upTo.filter((e) => e.kind !== 'STORE_SALES_HOUR' || new Date(e.at).getTime() + 3_600_000 <= new Date(at).getTime());
    const sales = done.filter((e) => e.kind === 'STORE_SALES_HOUR');
    const critical = upTo.filter((e) => e.kind === 'STOCK_BELOW_MIN' && branches.get(e.branchCode?.toUpperCase() ?? '')?.kind !== 'STORE').reduce((a, e) => a + (e.n ?? 0), 0);
    out.push({
      id: `kpi-${date}-${h}`,
      kind: 'KPI_SNAPSHOT',
      at,
      branchCode: null,
      docNo: null,
      n: null,
      amount: null,
      kpi: {
        revenue: (sales.reduce((a, e) => a + Number(e.amount ?? 0), 0) + sum('INVOICE_POSTED')).toFixed(2),
        receipts: sales.reduce((a, e) => a + (e.n ?? 0), 0),
        poPending: Math.max(0, count('PO_SUBMITTED') - count('PO_APPROVED')),
        tripsDone: count('TRIP_RETURNED'),
        tripsPlanned: planned,
        stockCritical: critical,
      },
    });
  }
  return out;
}
