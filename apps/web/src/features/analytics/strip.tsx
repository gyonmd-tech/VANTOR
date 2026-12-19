'use client';

import clsx from 'clsx';
import Link from 'next/link';
import type { TrendTopic } from '@vantor/contracts';
import { useMe } from '@/features/auth/use-me';
import { useInventorySummary } from '@/features/dashboard/api';
import { useDistributionSummary } from '@/features/distribution/api';
import { usePosSummary } from '@/features/pos/api';
import { usePurchasingSummary } from '@/features/purchasing/api';
import { useSalesSummary } from '@/features/sales/api';
import { analyticsPerm, rp, useTrend } from './ui';

type Stat = { label: string; value: string; hint?: string; tone?: 'lime' | 'down' | 'up' | 'warn' };
const ANALYTICS_HREF: Record<TrendTopic, string> = { sales: '/analytics/sales', store: '/analytics/store', purchasing: '/analytics/stock', delivery: '/analytics/delivery', stock: '/analytics/stock' };

/** Summary strip above a list (spec m8 D11): live numbers from the module + a small trend from the marts. */
export function SummaryStrip({ stats, topic }: { stats: Stat[] | null; topic: TrendTopic }) {
  const t = useTrend(topic);
  const { data: me } = useMe();
  const perm = analyticsPerm(ANALYTICS_HREF[topic]);
  const canOpen = !perm || !!me?.permissions.includes(perm);
  const pts = t.data?.points ?? [];
  const max = Math.max(1, ...pts.map((p) => p.value));
  if (!stats) return null;
  return (
    <section aria-label="Ringkasan" className="grid grid-cols-[repeat(auto-fit,minmax(min(170px,100%),1fr))] gap-2.5 rounded-panel bg-surface p-3.5">
      {stats.map((s) => (
        <div key={s.label} className={clsx('flex flex-col gap-3.5 rounded-[18px] p-3.5', s.tone === 'lime' ? 'bg-accent text-accent-foreground' : 'bg-surface-2')}>
          <p className={clsx('text-[13px]', s.tone === 'lime' ? '' : 'text-muted')}>{s.label}</p>
          <div className="flex flex-wrap items-baseline justify-between gap-1.5">
            <span className="tabular text-[26px] font-light whitespace-nowrap">{s.value}</span>
            {s.hint ? <span className={clsx('text-xs', s.tone === 'down' && 'text-danger', s.tone === 'up' && 'text-success', s.tone === 'warn' && 'text-warning', !s.tone && 'text-muted')}>{s.hint}</span> : null}
          </div>
        </div>
      ))}
      {pts.length ? (
        <div className="col-span-2 flex min-w-0 flex-col gap-2 rounded-[18px] bg-surface-2 p-3.5">
          <div className="flex justify-between gap-2 text-[13px]">
            <span className="text-muted">{t.data?.label}</span>
            {canOpen ? (
              <Link href={ANALYTICS_HREF[topic]} className="hover:underline">
                Analitik ›
              </Link>
            ) : null}
          </div>
          <div role="img" aria-label={`${t.data?.label}: ${pts.length} titik, terakhir ${t.data?.unit === 'rupiah' ? rp(pts.at(-1)!.value) : pts.at(-1)!.value}`} className="flex h-14 items-end gap-0.5">
            {pts.map((p) => (
              <span key={p.at} className="flex-1 rounded-[3px] bg-foreground" style={{ height: Math.max(3, Math.round((p.value / max) * 56)) }} title={`${p.at}: ${t.data?.unit === 'rupiah' ? rp(p.value) : p.value}`} />
            ))}
          </div>
          <span className="text-xs text-muted">sumber: dbt</span>
        </div>
      ) : null}
    </section>
  );
}

const n = (v: number) => v.toLocaleString('id-ID');

/** The strip for each list page, from the summaries the dashboard already uses. */
export function ListStrip({ page }: { page: 'pr' | 'po' | 'supplier-invoices' | 'so' | 'invoices' | 'trips' | 'stock' | 'transfers' | 'sessions' }) {
  const { data: me } = useMe();
  const pur = usePurchasingSummary(['pr', 'po', 'supplier-invoices'].includes(page));
  const sal = useSalesSummary(['so', 'invoices'].includes(page));
  const dis = useDistributionSummary(page === 'trips');
  const inv = useInventorySummary('', ['stock', 'transfers'].includes(page));
  const pos = usePosSummary(page === 'sessions');
  if (!me) return null;
  let stats: Stat[] | null = null;
  let topic: TrendTopic = 'sales';
  if ((page === 'pr' || page === 'po' || page === 'supplier-invoices') && pur.data) {
    const s = pur.data;
    topic = 'purchasing';
    stats =
      page === 'supplier-invoices'
        ? [
            { label: 'Jatuh tempo ≤ 7 hari', value: n(s.invoicesDue7), hint: rp(Number(s.invoicesDue7Value)), tone: s.invoicesDue7 ? 'lime' : undefined },
            { label: 'PO terbuka', value: n(s.openOrders), hint: rp(Number(s.openValue)) },
            { label: 'PO terlambat', value: n(s.lateOrders), tone: s.lateOrders ? 'down' : undefined },
          ]
        : [
            { label: page === 'pr' ? 'PR menunggu di-PO' : 'PO terbuka', value: n(page === 'pr' ? s.submittedRequests : s.openOrders), hint: page === 'pr' ? undefined : rp(Number(s.openValue)) },
            { label: 'Menunggu approval', value: n(s.pendingApproval), tone: s.pendingApproval ? 'lime' : undefined },
            { label: 'Terlambat datang', value: n(s.lateOrders), tone: s.lateOrders ? 'down' : undefined },
            { label: 'Tagihan ≤ 7 hari', value: n(s.invoicesDue7), hint: rp(Number(s.invoicesDue7Value)) },
          ];
  }
  if ((page === 'so' || page === 'invoices') && sal.data) {
    const s = sal.data;
    topic = 'sales';
    stats = [
      { label: 'Penjualan bulan ini', value: rp(Number(s.monthSales)), hint: `${n(s.monthInvoices)} faktur` },
      { label: 'SO menunggu approval', value: n(s.pendingApproval), tone: s.pendingApproval ? 'lime' : undefined },
      { label: 'SO belum terkirim', value: n(s.confirmedOpen), hint: s.inTransit ? `${n(s.inTransit)} di jalan` : undefined },
      { label: 'Piutang lewat tempo', value: rp(Number(s.ar.overdue)), tone: Number(s.ar.overdue) > 0 ? 'down' : undefined },
    ];
  }
  if (page === 'trips' && dis.data) {
    const s = dis.data;
    topic = 'delivery';
    stats = [
      { label: 'Siap muat', value: n(s.readyToLoad), tone: s.readyToLoad ? 'lime' : undefined },
      { label: 'Trip direncanakan', value: n(s.tripsPlanned) },
      { label: 'Di jalan', value: n(s.tripsOnRoad) },
      { label: 'Menunggu tutup trip', value: n(s.tripsToSettle), hint: `kas sopir ${rp(Number(s.driverCash))}`, tone: s.tripsToSettle ? 'warn' : undefined },
    ];
  }
  if ((page === 'stock' || page === 'transfers') && inv.data) {
    const s = inv.data;
    topic = 'stock';
    stats = [
      ...(s.value !== undefined ? [{ label: 'Nilai persediaan', value: rp(Number(s.value)) }] : []),
      { label: 'Perlu dipesan', value: n(s.reorderNeeded), tone: s.reorderNeeded ? 'lime' : undefined },
      { label: 'Transfer di jalan', value: n(s.inTransit) },
      { label: 'ED ≤ 30 hari', value: n(s.nearExpiry30), tone: s.nearExpiry30 ? 'warn' : undefined },
    ];
  }
  if (page === 'sessions' && pos.data) {
    const s = pos.data;
    topic = 'store';
    stats = [
      { label: 'Penjualan hari ini', value: rp(Number(s.salesToday)), hint: `${n(s.transactions)} struk` },
      { label: 'Sesi berjalan', value: n(s.openSessions) },
      { label: 'Selisih perlu verifikasi', value: n(s.toVerify), tone: s.toVerify ? 'warn' : undefined },
      { label: 'Kasir ditandai', value: n(s.flaggedCashiers), tone: s.flaggedCashiers ? 'lime' : undefined },
    ];
  }
  return <SummaryStrip stats={stats} topic={topic} />;
}
