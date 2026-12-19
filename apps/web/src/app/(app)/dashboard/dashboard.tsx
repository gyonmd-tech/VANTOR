'use client';

import { P, type ApprovalRequestDto, type InventorySummaryDto } from '@vantor/contracts';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Alert, Badge, Code } from '@/components/ui';
import { Avatar, EmptyState, Panel, StatCard } from '@/components/kit';
import { IconAlert, IconBox, IconCart, IconClipboard, IconLock, IconPlus, IconSliders, IconTransfer } from '@/components/icons';
import { useApprovalCount, useApprovals } from '@/features/admin/api';
import { useCan, useHydrated, useMe } from '@/features/auth/use-me';
import { useInventorySummary } from '@/features/dashboard/api';
import { usePurchasingSummary } from '@/features/purchasing/api';
import { useAccountingSummary } from '@/features/accounting/api';
import { useSalesSummary } from '@/features/sales/api';
import { useDistributionSummary } from '@/features/distribution/api';
import { usePosSummary } from '@/features/pos/api';
import { roleLabel } from '@/features/dashboard/roles';
import { StatusBadge, WarehouseSelect } from '@/features/inventory/ui';
import { formatQty, formatRupiah, formatRupiahShort, timeAgo } from '@/lib/format';

const jakartaHour = () => Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Jakarta' }).format(new Date()));
const greeting = (h: number) => (h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 19 ? 'Selamat sore' : 'Selamat malam');
const today = () => new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' }).format(new Date());

/**
 * Role dashboard (design system v1). One page, composed by permission:
 * - stock managers (transfer.manage) get the warehouse view: KPIs, transfer flow, open work;
 * - store heads (transfer.receive without manage) get the store view: incoming goods first;
 * - approvers get their queue; everyone gets quick links.
 */
export function Dashboard() {
  const hydrated = useHydrated();
  const { data: me } = useMe();
  const perms = new Set(me?.permissions ?? []);
  const hasStock = perms.has(P.stock.view);
  const manages = perms.has(P.transfer.manage);
  const storeView = hasStock && !manages && perms.has(P.transfer.receive);
  const decides = perms.has(P.approval.decide);
  const [warehouseId, setWarehouseId] = useState('');
  const summary = useInventorySummary(warehouseId, hasStock);
  const count = useApprovalCount();
  const pending = hydrated ? (count.data?.pending ?? 0) : 0;
  const s = summary.data;
  const firstName = me?.fullName.split(' ')[0] ?? '';

  return (
    <>
      <header className="flex flex-wrap items-end gap-3 px-1">
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="text-[30px] leading-tight font-normal tracking-tight">{hydrated && me ? `${greeting(jakartaHour())}, ${firstName}` : 'Selamat datang'}</h1>
          <p className="mt-1 text-[13px] text-muted">{hydrated && me ? `${today()} · ${roleLabel(me.roles)}` : ' '}</p>
        </div>
        {hasStock && (s?.warehouses.length ?? 0) > 1 ? <WarehouseSelect value={warehouseId} onChange={setWarehouseId} /> : null}
        {manages ? (
          <Link href="/inventory/transfers" className="inline-flex h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground hover:opacity-90">
            <IconPlus size={16} />
            Buat transfer
          </Link>
        ) : storeView ? (
          <Link href="/inventory/transfers" className="inline-flex h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground hover:opacity-90">
            <IconPlus size={16} />
            Minta stok
          </Link>
        ) : null}
      </header>

      {summary.error ? <Alert>{summary.error.message}</Alert> : null}

      {hasStock && s ? (
        storeView ? (
          <StoreView s={s} pending={decides ? pending : 0} />
        ) : (
          <WarehouseView s={s} pending={decides ? pending : 0} showFlow={manages} />
        )
      ) : hasStock ? (
        <p className="px-1 text-sm text-muted">Memuat ringkasan…</p>
      ) : null}

      {perms.has(P.posReport.view) ? <StoreStrip /> : null}
      {perms.has(P.trip.view) ? <DistributionStrip /> : null}
      {perms.has(P.salesOrder.view) ? <SalesStrip /> : null}
      {perms.has(P.ap.view) ? <FinanceStrip /> : null}
      {perms.has(P.purchaseOrder.view) ? <PurchasingStrip /> : null}

      <div className="grid items-start gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {hasStock && s ? <OpenTransfers s={s} /> : null}
        {decides ? <ApprovalQueue /> : null}
        {hasStock && s ? <SidePanels s={s} /> : null}
        {!hasStock && !decides ? <QuickLinks /> : null}
      </div>

      {s?.valueByWarehouse && s.valueByWarehouse.length > 1 ? <ValueChart rows={s.valueByWarehouse} /> : null}
    </>
  );
}

function WarehouseView({ s, pending, showFlow }: { s: InventorySummaryDto; pending: number; showFlow: boolean }) {
  return (
    <>
      <section aria-label="Ringkasan" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {s.value !== undefined ? <StatCard label="Nilai persediaan" value={formatRupiahShort(s.value)} href="/inventory" /> : null}
        <StatCard label="SKU tersedia" value={formatQty(String(s.skuInStock))} href="/inventory" />
        <StatCard label="Perlu dipesan" value={s.reorderNeeded} href="/inventory/reorder" tone={s.reorderNeeded ? 'warning' : undefined} />
        <StatCard label="ED ≤ 30 hari" value={s.nearExpiry30} href="/inventory/exceptions" tone={s.nearExpiry30 ? 'danger' : undefined} />
        <StatCard label="Dalam perjalanan" value={s.inTransit} hint="transfer" href="/inventory/transfers" />
        {pending ? (
          <StatCard label="Menunggu keputusan Anda" value={pending} tone="accent" href="/approvals" />
        ) : (
          <StatCard label="Stok minus (toko)" value={s.negative} href="/inventory/exceptions" tone={s.negative ? 'danger' : undefined} />
        )}
      </section>
      {showFlow ? <TransferFlow flow={s.flow} /> : null}
    </>
  );
}

function StoreView({ s, pending }: { s: InventorySummaryDto; pending: number }) {
  const incoming = s.openTransfers.find((t) => t.incoming && t.status === 'SHIPPED');
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)]">
      {incoming ? (
        <section className="flex flex-col gap-3 rounded-panel bg-accent p-5 text-accent-foreground">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Barang sedang datang</h2>
            <Badge tone="info">Dalam perjalanan</Badge>
          </div>
          <p className="flex items-baseline gap-2">
            <span className="text-[44px] leading-none font-light">{incoming.lineCount}</span>
            <span className="text-sm">baris dari {incoming.from.code}</span>
          </p>
          <Code>{incoming.docNo}</Code>
          <Link href={`/inventory/transfers/${incoming.id}`} className="flex h-12 items-center justify-center rounded-full bg-primary text-[15px] font-medium text-primary-foreground">
            Terima barang
          </Link>
        </section>
      ) : (
        <section className="flex flex-col justify-between gap-4 rounded-panel bg-surface p-5">
          <div>
            <h2 className="text-sm font-semibold">Tidak ada barang yang sedang datang</h2>
            <p className="mt-1 text-[13px] text-muted">Minta stok ke gudang pusat bila ada yang menipis.</p>
          </div>
          <Link href="/inventory/transfers" className="inline-flex h-11 items-center justify-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground">
            Minta stok
          </Link>
        </section>
      )}
      <section aria-label="Ringkasan toko" className="grid grid-cols-2 gap-3">
        <StatCard label="Stok minus" value={s.negative} hint="produk" href="/inventory/exceptions" tone={s.negative ? 'danger' : undefined} />
        <StatCard label="Perlu dipesan" value={s.reorderNeeded} hint="di bawah min" href="/inventory/reorder" />
        {pending ? <StatCard label="Menunggu keputusan Anda" value={pending} tone="accent" href="/approvals" /> : <StatCard label="SKU tersedia" value={formatQty(String(s.skuInStock))} href="/inventory" />}
        <StatCard label="Permintaan terbuka" value={s.openTransfers.filter((t) => t.incoming && t.status !== 'SHIPPED').length} hint="menunggu DC" href="/inventory/transfers" />
      </section>
    </div>
  );
}

function TransferFlow({ flow }: { flow: InventorySummaryDto['flow'] }) {
  const max = Math.max(1, flow.requested);
  const stages: { label: string; value: number; tone: 'first' | 'mid' | 'last' }[] = [
    { label: 'Diminta / dibuat', value: flow.requested, tone: 'first' },
    { label: 'Disetujui', value: flow.approved, tone: 'mid' },
    { label: 'Dikirim', value: flow.shipped, tone: 'mid' },
    { label: 'Ada selisih', value: flow.variance, tone: 'mid' },
    { label: 'Diterima', value: flow.received, tone: 'last' },
  ];
  return (
    <Panel title="Alur transfer" subtitle={`Dokumen ${flow.days} hari terakhir · sampai tahap mana`} href="/inventory/transfers">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {stages.map((st) => (
          <div key={st.label} className="flex flex-col gap-3 rounded-[18px] bg-surface-2 p-3">
            <div className="flex items-center justify-between gap-2">
              <Badge tone={st.tone === 'first' ? 'accent' : st.tone === 'last' ? 'ink' : 'neutral'} dot={st.tone === 'mid'}>
                {st.label}
              </Badge>
              <span className="text-xs text-muted tabular">{Math.round((st.value / max) * 100)}%</span>
            </div>
            <div className="flex h-20 items-end">
              {st.tone === 'last' ? (
                <div className="h-3.5 w-full rounded-full bg-accent" />
              ) : (
                <div className="hatch w-full rounded-xl border border-neutral-dot/70" style={{ height: `${Math.max(8, (st.value / max) * 100)}%` }} />
              )}
            </div>
            <p className="flex items-baseline gap-1.5">
              <span className="tabular text-[32px] leading-none font-light">{st.value}</span>
              <span className="text-xs text-muted">dokumen</span>
            </p>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function OpenTransfers({ s }: { s: InventorySummaryDto }) {
  return (
    <Panel title="Transfer terbuka" subtitle="Menunggu disetujui, dikirim, atau diterima" href="/inventory/transfers">
      {s.openTransfers.length === 0 ? (
        <EmptyState title="Tidak ada transfer terbuka" description="Semua permintaan sudah selesai diproses." />
      ) : (
        <ul className="divide-y divide-border">
          {s.openTransfers.map((t) => (
            <li key={t.id}>
              <Link href={`/inventory/transfers/${t.id}`} className="grid grid-cols-[auto_1fr_auto] items-center gap-3 py-2.5 hover:opacity-80">
                <IconTransfer className={t.incoming ? 'text-info' : 'text-muted'} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">
                    {t.from.code} → {t.to.code}
                  </span>
                  <span className="block truncate font-mono text-xs text-muted">
                    {t.docNo} · {t.lineCount} baris · {timeAgo(t.createdAt)}
                  </span>
                </span>
                <StatusBadge kind="transfer" status={t.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function ApprovalQueue() {
  const { data, isLoading } = useApprovals({ box: 'mine', page: 1, pageSize: 4 });
  const rows = (data?.data ?? []) as ApprovalRequestDto[];
  return (
    <Panel title="Menunggu keputusan Anda" subtitle="Approval yang bisa Anda putuskan sekarang" actions={data?.meta.total ? <Badge tone="accent" dot={false}>{data.meta.total} menunggu</Badge> : undefined}>
      {isLoading ? (
        <p className="text-sm text-muted">Memuat…</p>
      ) : rows.length === 0 ? (
        <EmptyState title="Tidak ada yang menunggu" description="Antrean approval Anda kosong." />
      ) : (
        <div className="flex flex-col gap-2.5">
          {rows.map((r) => (
            <div key={r.id} className="flex flex-col gap-2 rounded-card bg-surface-2 p-3">
              <div className="flex items-center gap-2.5">
                <Avatar name={r.requester.fullName} size={38} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {r.requester.fullName}
                    {r.branch ? <span className="font-normal text-muted"> · {r.branch.code}</span> : null}
                  </span>
                  <span className="block truncate text-[13px] text-muted">{r.summary.title}</span>
                </span>
                <Link href="/approvals" className="inline-flex h-9 items-center rounded-full bg-surface px-3.5 text-[13px] font-medium">
                  Tinjau
                </Link>
              </div>
              <div className="flex items-center justify-between gap-2">
                <Badge tone="accent" dot={false}>
                  {r.docTypeLabel}
                </Badge>
                <span className="text-xs text-muted">
                  {r.amount ? `${formatRupiah(r.amount)} · ` : ''}
                  {timeAgo(r.createdAt)}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

function MiniPanel({ icon, title, total, href, children }: { icon: ReactNode; title: string; total: number; href: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5 rounded-panel bg-surface p-4">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 text-sm font-medium">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-surface-2">{icon}</span>
          {title}
        </span>
        <Link href={href} className="text-[13px] tabular hover:underline">
          {total} ›
        </Link>
      </div>
      {children}
    </section>
  );
}

function SidePanels({ s }: { s: InventorySummaryDto }) {
  return (
    <div className="flex flex-col gap-3">
      <MiniPanel icon={<IconAlert size={13} />} title="Mendekati kedaluwarsa" total={s.nearExpiry30} href="/inventory/exceptions">
        {s.topNearExpiry.length === 0 ? <p className="text-[13px] text-muted">Tidak ada batch dengan ED ≤ 30 hari.</p> : null}
        {s.topNearExpiry.map((n) => (
          <div key={`${n.product.id}${n.locationCode}`} className="flex justify-between gap-2 text-[13px]">
            <span className="min-w-0 truncate">
              {n.product.name} · <Code>{n.locationCode}</Code>
            </span>
            <span className={n.daysLeft <= 7 ? 'shrink-0 text-danger' : 'shrink-0 text-warning'}>{n.daysLeft} hari</span>
          </div>
        ))}
      </MiniPanel>
      <MiniPanel icon={<IconCart size={13} />} title="Perlu dipesan" total={s.reorderNeeded} href="/inventory/reorder">
        {s.topReorder.length === 0 ? <p className="text-[13px] text-muted">Semua di atas titik pesan ulang.</p> : null}
        {s.topReorder.map((r) => (
          <div key={`${r.product.id}${r.warehouseCode}`} className="flex justify-between gap-2 text-[13px]">
            <span className="min-w-0 truncate">
              {r.product.name} · <Code>{r.warehouseCode}</Code>
            </span>
            <span className="shrink-0 text-muted tabular">
              {formatQty(r.onHand)} / min {formatQty(r.minQty)}
            </span>
          </div>
        ))}
      </MiniPanel>
      {s.negative ? (
        <MiniPanel icon={<IconSliders size={13} />} title="Stok minus (toko)" total={s.negative} href="/inventory/exceptions">
          {s.topNegative.map((n) => (
            <div key={`${n.product.id}${n.locationCode}`} className="flex justify-between gap-2 text-[13px]">
              <span className="min-w-0 truncate">
                {n.product.name} · <Code>{n.warehouseCode}</Code>
              </span>
              <span className="shrink-0 text-danger tabular">{formatQty(n.qtyOnHand)}</span>
            </div>
          ))}
        </MiniPanel>
      ) : null}
      {s.openCounts.length ? (
        <MiniPanel icon={<IconLock size={13} />} title="Rak terkunci (opname)" total={s.openCounts.length} href="/inventory/counts">
          {s.openCounts.map((c) => (
            <Link key={c.id} href={`/inventory/counts/${c.id}`} className="flex flex-col gap-1.5 text-[13px] hover:opacity-80">
              <span className="flex justify-between gap-2">
                <span className="min-w-0 truncate">
                  <Code>{c.locations.join(', ')}</Code> · {c.warehouse.code}
                </span>
                <span className="shrink-0 text-muted tabular">
                  {c.counted}/{c.total}
                </span>
              </span>
              <span className="h-1.5 rounded-full bg-surface-2">
                <span className="block h-1.5 rounded-full bg-primary" style={{ width: `${c.total ? Math.round((c.counted / c.total) * 100) : 0}%` }} />
              </span>
            </Link>
          ))}
        </MiniPanel>
      ) : null}
    </div>
  );
}

function ValueChart({ rows }: { rows: NonNullable<InventorySummaryDto['valueByWarehouse']> }) {
  const max = Math.max(1, ...rows.map((r) => Number(r.value)));
  return (
    <Panel title="Nilai persediaan per gudang" subtitle="Harga pokok rata-rata × stok saat ini">
      <div className="flex flex-col gap-3">
        {rows.map((r, i) => (
          <div key={r.warehouse.id} className="grid grid-cols-[72px_1fr_96px] items-center gap-3">
            <Code>{r.warehouse.code}</Code>
            <div className="h-7 rounded-lg bg-surface-2">
              <div className={i === 0 ? 'h-7 rounded-lg bg-primary' : 'h-7 rounded-lg bg-neutral-dot'} style={{ width: `${Math.max(1, (Number(r.value) / max) * 100)}%` }} />
            </div>
            <span className="text-right text-[13px] tabular">{formatRupiahShort(r.value)}</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function QuickLinks() {
  const canProducts = useCan(P.product.view);
  const links = [
    ...(canProducts ? [{ href: '/products', label: 'Produk', icon: <IconBox /> }] : []),
    { href: '/approvals', label: 'Approval', icon: <IconClipboard /> },
  ];
  return (
    <Panel title="Mulai dari sini">
      <div className="grid grid-cols-2 gap-2.5">
        {links.map((l) => (
          <Link key={l.href} href={l.href} className="flex flex-col gap-2.5 rounded-card bg-surface-2 p-4 text-sm font-medium hover:brightness-[0.98]">
            {l.icon}
            {l.label}
          </Link>
        ))}
      </div>
    </Panel>
  );
}

/** Purchasing at a glance (M3) for everyone who may see POs. */
function PurchasingStrip() {
  const { data: s } = usePurchasingSummary(true);
  if (!s) return null;
  return (
    <Panel title="Pembelian" subtitle="PO, penerimaan, dan tagihan supplier" href="/purchasing/orders" hrefLabel="Purchase order">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-5">
        <MiniStat label="PR menunggu di-PO" value={s.submittedRequests} href="/purchasing/requests" />
        <MiniStat label="PO menunggu approval" value={s.pendingApproval} href="/purchasing/orders" warn={s.pendingApproval > 0} />
        <MiniStat label="PO terbuka" value={s.openOrders} hint={formatRupiahShort(s.openValue)} href="/purchasing/outstanding" />
        <MiniStat label="PO terlambat" value={s.lateOrders} href="/purchasing/outstanding" danger={s.lateOrders > 0} />
        <MiniStat label="Tagihan jatuh tempo ≤ 7 hari" value={s.invoicesDue7} hint={formatRupiahShort(s.invoicesDue7Value)} href="/purchasing/invoices" warn={s.invoicesDue7 > 0} />
      </div>
    </Panel>
  );
}

function SalesStrip() {
  const { data: s } = useSalesSummary(true);
  if (!s) return null;
  return (
    <Panel title="Penjualan" subtitle="Order, pengiriman, piutang, dan uang di salesman" href="/sales/orders" hrefLabel="Sales order">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
        <MiniStat label="Penjualan bulan ini" value={formatRupiahShort(s.monthSales)} hint={`${s.monthInvoices} faktur`} href="/sales/invoices" />
        <MiniStat label="SO menunggu approval" value={s.pendingApproval} href="/sales/orders" warn={s.pendingApproval > 0} />
        <MiniStat label="SO belum terkirim" value={s.confirmedOpen} hint={s.inTransit ? `${s.inTransit} di jalan` : undefined} href="/sales/deliveries" />
        <MiniStat label="Piutang lewat tempo" value={formatRupiahShort(s.ar.overdue)} href="/sales/receivables" danger={Number(s.ar.overdue) > 0} />
        <MiniStat label="Belum disetor salesman" value={formatRupiahShort(s.undeposited)} href="/sales/deposits" warn={Number(s.undeposited) > 0} />
        <MiniStat label="Giro jatuh tempo ≤ 7 hari" value={s.girosDue7} hint={formatRupiahShort(s.girosDue7Value)} href="/sales/receivables" />
      </div>
    </Panel>
  );
}

function DistributionStrip() {
  const { data: s } = useDistributionSummary(true);
  if (!s) return null;
  return (
    <Panel title="Distribusi" subtitle="Picking, trip di jalan, setoran sopir" href="/distribution/trips" hrefLabel="Trip">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
        <MiniStat label="Pick list berjalan" value={s.pickOpen} href="/distribution/pick-lists" />
        <MiniStat label="Surat jalan siap muat" value={s.readyToLoad} href="/distribution/trips" warn={s.readyToLoad > 0} />
        <MiniStat label="Trip direncanakan" value={s.tripsPlanned} href="/distribution/trips" />
        <MiniStat label="Trip di jalan" value={s.tripsOnRoad} href="/distribution/trips" />
        <MiniStat label="Menunggu tutup trip" value={s.tripsToSettle} hint={`Kas sopir ${formatRupiahShort(s.driverCash)}`} href="/distribution/trips" warn={s.tripsToSettle > 0} />
        <MiniStat label="Perlu dicek" value={s.conflicts} href="/distribution/trips" danger={s.conflicts > 0} />
      </div>
    </Panel>
  );
}

function StoreStrip() {
  const { data: s } = usePosSummary(true);
  if (!s) return null;
  const up = Number(s.salesYesterday) > 0 ? Math.round(((Number(s.salesToday) - Number(s.salesYesterday)) / Number(s.salesYesterday)) * 100) : null;
  return (
    <Panel title="Toko" subtitle="Kasir hari ini, sesi laci, dana belum cair" href="/store/sessions" hrefLabel="Sesi kasir">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-8">
        <MiniStat label="Penjualan hari ini" value={formatRupiahShort(s.salesToday)} hint={up === null ? 'kemarin –' : `${up >= 0 ? '+' : ''}${up}% vs kemarin`} href="/store/reports" />
        <MiniStat label="Transaksi" value={s.transactions} hint={`rata-rata ${formatRupiahShort(s.avgBasket)}`} href="/store/sessions" />
        <MiniStat label="Sesi berjalan" value={s.openSessions} href="/store/sessions" />
        <MiniStat label="Selisih perlu verifikasi" value={s.toVerify} href="/store/sessions" warn={s.toVerify > 0} />
        <MiniStat label="Perlu dicek (offline)" value={s.syncIssues} href="/store/sessions?tab=issues" warn={s.syncIssues > 0} />
        <MiniStat label="Kasir ditandai" value={s.flaggedCashiers} href="/store/reports?tab=cashiers&flagged=1" warn={s.flaggedCashiers > 0} />
        <MiniStat label="EDC/QRIS belum cair" value={formatRupiahShort(s.unsettled)} href="/store/money" />
        <MiniStat label="Voucher beredar" value={formatRupiahShort(s.vouchersOutstanding)} href="/store/money" />
      </div>
    </Panel>
  );
}

function FinanceStrip() {
  const { data: s } = useAccountingSummary(true);
  if (!s) return null;
  return (
    <Panel title="Keuangan" subtitle="Utang supplier, kas & bank, dan laba bulan berjalan" href="/accounting/payables" hrefLabel="Utang">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-5">
        <MiniStat label="Utang lewat tempo" value={formatRupiahShort(s.ap.overdue)} href="/accounting/payables" danger={Number(s.ap.overdue) > 0} />
        <MiniStat label="Jatuh tempo ≤ 7 hari" value={formatRupiahShort(s.ap.week)} href="/accounting/payables" warn={Number(s.ap.week) > 0} />
        <MiniStat label="Saldo kas & bank" value={formatRupiahShort(s.cashBalance)} href="/accounting/cash" />
        <MiniStat label="Laba bulan ini" value={formatRupiahShort(s.netIncomeMonth)} href="/accounting/reports" danger={Number(s.netIncomeMonth) < 0} />
        <MiniStat label="Menunggu approval" value={s.pendingApprovals} hint={s.failedEvents ? `${s.failedEvents} event gagal` : undefined} href="/approvals" warn={s.pendingApprovals > 0} />
      </div>
    </Panel>
  );
}

function MiniStat({ label, value, hint, href, warn, danger }: { label: string; value: number | string; hint?: string; href: string; warn?: boolean; danger?: boolean }) {
  return (
    <Link href={href} className="flex flex-col justify-between gap-3 rounded-card bg-surface-2 p-3.5 hover:brightness-[0.98]">
      <span className="text-[13px] text-muted">{label}</span>
      <span className="flex items-baseline justify-between gap-2">
        <span className={`text-[28px] leading-none font-light tabular ${danger ? 'text-danger' : warn ? 'text-warning' : ''}`}>{value}</span>
        {hint ? <span className="text-xs text-muted">{hint}</span> : null}
      </span>
    </Link>
  );
}
