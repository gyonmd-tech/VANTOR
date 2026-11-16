'use client';

import type { WorkspaceDef, WorkspaceId } from '@vantor/contracts';
import { useAccountingSummary } from '@/features/accounting/api';
import { useInventorySummary } from '@/features/dashboard/api';
import { useDistributionSummary } from '@/features/distribution/api';
import { usePosSummary } from '@/features/pos/api';
import { usePurchasingSummary } from '@/features/purchasing/api';
import { useSalesSummary } from '@/features/sales/api';
import { formatRupiahShort } from '@/lib/format';

/** What needs attention in a workspace: one number with a plain sentence + one secondary line. */
export type Attention = { main: { n: string; label: string } | null; sub: string; short: string };

/** Reads the existing per-module summaries (the same the dashboard strips use). */
export function useAttention(all: WorkspaceDef[]): Partial<Record<WorkspaceId, Attention>> {
  const has = (id: WorkspaceId) => all.some((w) => w.id === id);
  const inv = useInventorySummary('', has('gudang'));
  const pur = usePurchasingSummary(has('purchasing'));
  const sal = useSalesSummary(has('penjualan'));
  const dis = useDistributionSummary(has('distribusi'));
  const pos = usePosSummary(has('toko'));
  const acc = useAccountingSummary(has('keuangan'));
  const pick = (n: number, label: string, sub: string, short: string): Attention => (n > 0 ? { main: { n: String(n), label }, sub, short } : { main: null, sub, short: 'Semua beres' });
  const out: Partial<Record<WorkspaceId, Attention>> = {};
  if (inv.data) out.gudang = pick(inv.data.reorderNeeded, 'barang di bawah minimum', `${inv.data.inTransit} transfer sedang di jalan`, `${inv.data.reorderNeeded} perlu dipesan`);
  if (pur.data) out.purchasing = pick(pur.data.pendingApproval, 'PO menunggu persetujuan', `${pur.data.lateOrders} PO terlambat datang`, `${pur.data.pendingApproval} PO menunggu`);
  if (sal.data) out.penjualan = pick(sal.data.pendingApproval, 'pesanan menunggu persetujuan', `${formatRupiahShort(sal.data.ar.overdue)} piutang lewat jatuh tempo`, `${sal.data.pendingApproval} SO menunggu`);
  if (dis.data) out.distribusi = pick(dis.data.readyToLoad, 'surat jalan siap dimuat', `${dis.data.tripsToSettle} trip menunggu ditutup`, `${dis.data.readyToLoad} siap muat`);
  if (pos.data) out.toko = pick(pos.data.flaggedCashiers, 'kasir perlu dicek hari ini', `${pos.data.openSessions} sesi kasir sedang berjalan`, `${pos.data.flaggedCashiers} kasir dicek`);
  if (acc.data) out.keuangan = pick(acc.data.pendingApprovals, 'dokumen menunggu persetujuan', `Saldo kas & bank ${formatRupiahShort(acc.data.cashBalance)}`, `${acc.data.pendingApprovals} menunggu`);
  out.kasir = { main: null, sub: 'Buka layar jualan di terminal toko', short: 'Siap dipakai' };
  return out;
}
