'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { P, type ForecastSeriesDto, type Paginated, type ReorderProposalDto, type StockAnalyticsDto } from '@vantor/contracts';
import { useCan } from '@/features/auth/use-me';
import { api } from '@/lib/api';
import { formatQty } from '@/lib/format';
import { Card, Chip, Legend } from './ui';

const KEY = ['inventory', 'reorder-proposals'];

function Change({ from, to }: { from: string | null; to: string }) {
  const up = from === null || Number(to) > Number(from);
  return (
    <span className="whitespace-nowrap">
      <span className="text-muted">{from === null ? '–' : formatQty(from)}</span> → <b className={up ? 'font-semibold text-success' : 'font-semibold text-danger'}>{formatQty(to)}</b>
    </span>
  );
}

function ForecastChart({ p }: { p: ReorderProposalDto }) {
  const { data } = useQuery({ queryKey: ['analytics', 'forecast', p.product.id, p.warehouse.id], queryFn: () => api<ForecastSeriesDto>('/analytics/forecast', { query: { productId: p.product.id, warehouseId: p.warehouse.id } }) });
  const max = Math.max(1, ...(data?.history ?? []).map((h) => h.qty), ...(data?.forecast ?? []).map((f) => f.hi));
  const h = (v: number) => Math.round((v / max) * 160);
  return (
    <div className="flex flex-col gap-2">
      <Legend items={[['Terjual (minggu)', '#16181A'], ['Forecast', '#2F5BD3'], ['Rentang 80%', '#E4ECFB']]} />
      <div role="img" aria-label={`${p.product.name} di ${p.warehouse.code}: ${data?.history.length ?? 0} minggu terjual dan ${data?.forecast.length ?? 0} minggu forecast`} className="flex h-[170px] items-end gap-1">
        {(data?.history ?? []).map((x) => (
          <div key={`h${x.week}`} className="flex-1 rounded-md bg-foreground" style={{ height: h(x.qty) }} title={`${x.week}: ${formatQty(String(x.qty))}`} />
        ))}
        {(data?.forecast ?? []).map((x) => (
          <div key={`f${x.week}`} className="flex flex-1 flex-col justify-end" style={{ height: h(x.hi) }} title={`${x.week}: ${formatQty(String(Math.round(x.qty)))} (${formatQty(String(Math.round(x.lo)))}–${formatQty(String(Math.round(x.hi)))})`}>
            <div className="rounded-t-md bg-[#E4ECFB]" style={{ height: Math.max(0, h(x.hi) - h(x.qty)) }} />
            <div className="rounded-b-md bg-[#2F5BD3]" style={{ height: h(x.qty) }} />
          </div>
        ))}
      </div>
      <p className="text-xs text-muted">12 minggu terakhir · 8 minggu ke depan</p>
    </div>
  );
}

/** Forecast-based min/max proposals (spec m8 D8): a person approves or rejects (DP-R04). */
export function ReorderProposals({ accuracy }: { accuracy?: StockAnalyticsDto['accuracy'] }) {
  const qc = useQueryClient();
  const canDecide = useCan(P.reorder.approve);
  const list = useQuery({ queryKey: KEY, queryFn: () => api<Paginated<ReorderProposalDto>>('/inventory/reorder-proposals', { query: { pageSize: 25 } }) });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [focus, setFocus] = useState<string | null>(null);
  const rows = useMemo(() => list.data?.data ?? [], [list.data]);
  const focused = rows.find((r) => r.id === focus) ?? rows[0];
  const decide = useMutation({
    mutationFn: (decision: 'APPROVE' | 'REJECT') => api<{ approved: number; rejected: number; skipped: number }>('/inventory/reorder-proposals/decide', { method: 'POST', body: { ids: [...sel], decision } }),
    onSuccess: () => {
      setSel(new Set());
      void qc.invalidateQueries({ queryKey: KEY });
      void qc.invalidateQueries({ queryKey: ['inventory'] });
    },
  });
  const toggle = (id: string) => setSel((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  const total = list.data?.meta.total ?? 0;
  return (
    <>
      <Card title="Usulan min/max dari forecast" subtitle="Disetujui → min/max aktif berubah, daftar Perlu dipesan ikut menyesuaikan" right={<Chip tone="lime">{`${total} menunggu`}</Chip>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-[13px]">
            <thead>
              <tr className="text-xs text-muted">
                <th scope="col" className="w-9 rounded-l-xl bg-surface-2 px-2 py-2">
                  <span className="sr-only">Pilih</span>
                </th>
                {['Produk', 'Lokasi', 'Kelas', 'Forecast', 'Lead time', 'Min', 'Max', 'Alasan'].map((c, i) => (
                  <th key={c} scope="col" className={`bg-surface-2 px-2.5 py-2 font-medium whitespace-nowrap ${i >= 3 && i <= 6 ? 'text-right' : 'text-left'} last:rounded-r-xl`}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length ? (
                rows.map((r) => (
                  <tr key={r.id} className={focused?.id === r.id ? 'bg-surface-2/60' : ''}>
                    <td className="border-b border-border px-2 py-2.5">
                      <input type="checkbox" aria-label={`Pilih ${r.product.name}`} checked={sel.has(r.id)} onChange={() => toggle(r.id)} disabled={!canDecide} className="h-4 w-4 accent-foreground" />
                    </td>
                    <td className="border-b border-border px-2.5 py-2.5">
                      <button type="button" onClick={() => setFocus(r.id)} className="text-left hover:underline">
                        {r.product.name}
                      </button>
                    </td>
                    <td className="border-b border-border px-2.5 py-2.5">{r.warehouse.code}</td>
                    <td className="border-b border-border px-2.5 py-2.5">{r.abc ? <Chip tone={r.abc === 'A' ? 'lime' : r.xyz === 'Z' ? 'amber' : 'neutral'}>{`${r.abc}${r.xyz ?? ''}`}</Chip> : '–'}</td>
                    <td className="tabular border-b border-border px-2.5 py-2.5 text-right">{formatQty(r.dailyForecast)} /hari</td>
                    <td className="tabular border-b border-border px-2.5 py-2.5 text-right">{r.leadTimeDays} hari</td>
                    <td className="tabular border-b border-border px-2.5 py-2.5 text-right">
                      <Change from={r.currentMin} to={r.proposedMin} />
                    </td>
                    <td className="tabular border-b border-border px-2.5 py-2.5 text-right">
                      <Change from={r.currentMax} to={r.proposedMax} />
                    </td>
                    <td className="border-b border-border px-2.5 py-2.5">{r.reason}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-muted">
                    {list.isLoading ? 'Memuat…' : 'Tidak ada usulan yang menunggu.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <p className="text-[13px] text-muted">
            Stok pengaman = z(kelas) × deviasi permintaan × √lead time
            {accuracy?.length ? ` · akurasi forecast (MAPE): ${accuracy.map((a) => `${a.abc} ${a.mape}%`).join(', ')}` : ''}
          </p>
          {canDecide ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!sel.size || decide.isPending} onClick={() => decide.mutate('REJECT')} className="h-11 rounded-full bg-surface-2 px-[18px] text-sm font-medium disabled:opacity-40">
                Tolak yang dipilih
              </button>
              <button type="button" disabled={!sel.size || decide.isPending} onClick={() => decide.mutate('APPROVE')} className="h-11 rounded-full bg-primary px-[18px] text-sm font-medium text-primary-foreground disabled:opacity-40">
                {`Setujui ${sel.size || ''} terpilih`.replace('  ', ' ')}
              </button>
            </div>
          ) : (
            <span className="text-[13px] text-muted">Keputusan oleh Manajer Operasional / Direktur.</span>
          )}
        </div>
        {decide.data ? <p role="status" className="text-[13px] text-success">{`${decide.data.approved} disetujui, ${decide.data.rejected} ditolak${decide.data.skipped ? `, ${decide.data.skipped} dilewati (sudah diputus/kedaluwarsa)` : ''}.`}</p> : null}
      </Card>
      {focused ? (
        <Card title={`Forecast · ${focused.product.name}`} subtitle={`${focused.warehouse.code} · jumlah per minggu`}>
          <ForecastChart p={focused} />
        </Card>
      ) : null}
    </>
  );
}
