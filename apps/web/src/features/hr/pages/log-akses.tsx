'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useState } from 'react';
import { HR_ROLES, SENSITIVE_KINDS, type SensitiveKind } from '@vantor/contracts';
import { Dropdown } from '@/components/dropdown';
import { useAccessLog, useAccessResolutions, useHrLookups, useResolveAccess } from '../data';
import { avatarColor, daysBetween, fmtDate, initialsOf } from '../format';
import { KpiTile, PreviewBanner } from '../ui';

type Filter = 'semua' | 'tidak-biasa' | 'ekspor' | 'tanpa-alasan';
const KIND_COLOR: Record<SensitiveKind, string> = { NIK: '#2F6FE4', REKENING: '#A16207', GAJI: '#6447B5', KESEHATAN: '#BE185D', KOLOM: '#4338CA', EKSPOR: '#0F141B' };

export function LogAksesView() {
  const lookups = useHrLookups();
  const today = lookups.data?.today ?? '';
  const log = useAccessLog();
  const res = useAccessResolutions();
  const resolve = useResolveAccess();
  const [filter, setFilter] = useState<Filter>('semua');
  const [kind, setKind] = useState<SensitiveKind | ''>('');
  const rows = log.data ?? [];
  const resolved = new Map((res.data ?? []).map((r) => [r.id, r]));
  const open = rows.filter((r) => r.unusual && !resolved.has(r.id));
  const shown = rows.filter((r) => (filter === 'semua' || (filter === 'tidak-biasa' && r.unusual) || (filter === 'ekspor' && r.kind === 'EKSPOR') || (filter === 'tanpa-alasan' && !r.reason)) && (!kind || r.kind === kind));
  const actors = [...new Set(rows.map((r) => r.actorName))];
  const perDay = Array.from({ length: 7 }, (_, i) => rows.filter((r) => today && daysBetween(r.at.slice(0, 10), today) === 6 - i).length);
  const alert = open[0];
  const FILTERS: [Filter, string, number][] = [
    ['semua', 'Semua', rows.length],
    ['tidak-biasa', 'Tidak biasa', rows.filter((r) => r.unusual).length],
    ['ekspor', 'Ekspor', rows.filter((r) => r.kind === 'EKSPOR').length],
    ['tanpa-alasan', 'Tanpa alasan', rows.filter((r) => !r.reason).length],
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">HRD › Pengaturan › Akses data sensitif</p>
          <h1 className="text-[22px] leading-[30px] font-semibold">Siapa membuka data sensitif</h1>
          <p className="text-[12.5px] text-muted">Setiap kali NIK, rekening, atau kolom sensitif dibuka tanpa samaran, tercatat di sini. Catatan disimpan 2 tahun dan tidak bisa dihapus siapa pun.</p>
        </div>
        <PreviewBanner />
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile
          tone="ink"
          label="Dibuka 7 hari ini"
          value={rows.length}
          testId="kpi-opened"
          aside={
            <span className="flex h-7 items-end gap-[3px]" aria-hidden>
              {perDay.map((n, i) => (
                <span key={i} className="w-2 rounded-sm" style={{ height: `${Math.max(12, (n / Math.max(1, ...perDay)) * 100)}%`, background: rows.some((r) => r.unusual && today && daysBetween(r.at.slice(0, 10), today) === 6 - i) ? '#D93A3A' : '#C6EA1E' }} />
              ))}
            </span>
          }
        />
        <KpiTile
          tone="white"
          label="Orang yang membuka"
          value={actors.length}
          footer={
            <span className="flex">
              {actors.slice(0, 4).map((a, i) => (
                <span key={a} title={a} className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-surface text-[10px] font-semibold text-foreground" style={{ background: avatarColor(a), marginLeft: i ? -8 : 0 }}>
                  {initialsOf(a)}
                </span>
              ))}
            </span>
          }
        />
        <KpiTile tone="red" label="Tidak biasa" value={open.length} unit={open.length ? 'perlu dicek' : 'semua sudah dicek'} />
        <KpiTile tone="hr" label="Ekspor berisi data sensitif" value={rows.filter((r) => r.kind === 'EKSPOR').length} unit="file" footer="keduanya untuk laporan resmi" />
      </div>

      <div className="grid gap-3 2xl:grid-cols-[1fr_360px]">
        <section aria-label="Catatan akses" className="flex min-w-0 flex-col overflow-hidden rounded-tile bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.06)]">
          <div className="flex flex-wrap items-center gap-1.5 border-b border-surface-2 px-3.5 py-2.5">
            {FILTERS.map(([k, l, n]) => (
              <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={clsx('h-[30px] rounded-full px-3 text-xs font-semibold', filter === k ? 'bg-primary text-primary-foreground' : k === 'tidak-biasa' ? 'bg-danger-soft text-danger' : 'bg-background')}>
                {l} {n}
              </button>
            ))}
            <span className="flex-1" />
            <Dropdown variant="filter" prefix="Data" label="Jenis data" value={kind} onChange={(v) => setKind(v as SensitiveKind | '')} placeholder="Semua" options={[{ value: '', label: 'Semua' }, ...(Object.keys(SENSITIVE_KINDS) as SensitiveKind[]).map((k) => ({ value: k, label: SENSITIVE_KINDS[k] }))]} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-separate border-spacing-0 text-[12.5px]">
              <thead>
                <tr className="bg-surface-2 text-left text-[11px] font-semibold text-muted">
                  <th className="px-3.5 py-2">WAKTU</th>
                  <th className="px-2 py-2">SIAPA</th>
                  <th className="px-2 py-2">DATA YANG DIBUKA</th>
                  <th className="px-2 py-2">MILIK</th>
                  <th className="px-2 py-2">ALASAN</th>
                  <th className="px-3.5 py-2">DARI</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const done = resolved.get(r.id);
                  const d = today ? daysBetween(r.at.slice(0, 10), today) : 0;
                  return (
                    <tr key={r.id} className={clsx(r.unusual && !done && 'bg-danger-soft/40 shadow-[inset_3px_0_0_var(--color-danger)]')} data-testid="access-row">
                      <td className="border-t border-surface-2 px-3.5 py-2 font-mono text-[11.5px]">
                        {r.at.slice(11, 16).replace(':', '.')}
                        <span className="block text-[10.5px] text-muted">{d === 0 ? 'hari ini' : d === 1 ? 'kemarin' : fmtDate(r.at.slice(0, 10), { short: true, today })}</span>
                      </td>
                      <td className="border-t border-surface-2 px-2 py-2">
                        <span className="flex items-center gap-2">
                          <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-full text-[10.5px] font-semibold" style={{ background: avatarColor(r.actorName) }}>
                            {initialsOf(r.actorName)}
                          </span>
                          <span>
                            <span className="block font-semibold">{r.actorName}</span>
                            <span className="block text-[11px] text-muted">{HR_ROLES[r.actorRole]}</span>
                          </span>
                        </span>
                      </td>
                      <td className="border-t border-surface-2 px-2 py-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={r.kind === 'EKSPOR' ? { background: '#0F141B', color: '#fff' } : { background: `${KIND_COLOR[r.kind]}1A` }}>
                          {r.kind === 'EKSPOR' ? null : <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: KIND_COLOR[r.kind] }} />}
                          {SENSITIVE_KINDS[r.kind]}
                        </span>
                      </td>
                      <td className="border-t border-surface-2 px-2 py-2">{r.subject}</td>
                      <td className={clsx('border-t border-surface-2 px-2 py-2 text-xs', !r.reason ? 'font-semibold text-warning' : r.unusual ? 'text-danger' : 'text-muted')}>{r.reason ?? '— tidak diisi'}</td>
                      <td className="border-t border-surface-2 px-3.5 py-2 text-[11.5px] text-muted">
                        {r.from}
                        {done ? <span className="mt-0.5 block font-semibold text-success">✓ {done.action === 'WAJAR' ? 'ditandai wajar' : done.action === 'CABUT' ? 'akses dicabut sementara' : 'ditanyakan'}</span> : null}
                      </td>
                    </tr>
                  );
                })}
                {shown.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-muted">
                      Tidak ada catatan.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>

        <aside className="flex flex-col gap-3">
          {alert ? (
            <section aria-label="Perlu dicek" className="overflow-hidden rounded-tile bg-surface shadow-[0_0_0_2px_var(--color-danger),0_10px_24px_rgb(217_58_58/0.12)]">
              <p className="flex items-center gap-2 bg-danger px-4 py-3 text-white">
                <b>!</b>
                <b>Perlu dicek</b>
                <span className="ml-auto text-xs opacity-85">
                  {fmtDate(alert.at.slice(0, 10), { short: true, today })} · {alert.at.slice(11, 16).replace(':', '.')}
                </span>
              </p>
              <div className="flex flex-col gap-2.5 px-4 py-3.5">
                <p className="text-sm leading-5">
                  <b>{alert.actorName}</b> ({HR_ROLES[alert.actorRole]}) membuka <b>{alert.subject}</b>: {alert.unusual}.
                </p>
                <p className="text-xs text-muted">Alasan yang diisi: “{alert.reason ?? '—'}”</p>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => resolve.mutate({ id: alert.id, action: 'TANYA' })} className="h-[34px] flex-1 rounded-full bg-primary px-3 text-[12.5px] font-semibold text-primary-foreground">
                    Tanya {alert.actorName.split(' ')[0]}
                  </button>
                  <button type="button" onClick={() => resolve.mutate({ id: alert.id, action: 'CABUT' })} className="h-[34px] rounded-full bg-danger-soft px-3 text-[12.5px] font-semibold text-danger">
                    Cabut akses sementara
                  </button>
                </div>
                <button type="button" onClick={() => resolve.mutate({ id: alert.id, action: 'WAJAR' })} className="self-start text-xs text-muted underline">
                  Tandai wajar
                </button>
              </div>
            </section>
          ) : (
            <section className="rounded-tile bg-success-soft px-4 py-3 text-sm text-success" data-testid="no-alerts">
              Tidak ada akses tidak biasa yang belum dicek.
            </section>
          )}
          <section className="flex flex-col gap-2 rounded-tile bg-surface p-4">
            <p className="flex text-sm font-semibold">
              Siapa boleh lihat apa
              <Link href="/hrd/pengaturan?bagian=akses" className="ml-auto text-xs font-semibold">
                Ubah ›
              </Link>
            </p>
            <p className="text-[12.5px] leading-[18px] text-muted">Manajer HRD membuka langsung. Staf HRD & Keuangan harus menulis alasan. Atasan dan peran lain selalu melihat versi tersamar.</p>
            <p className="rounded-xl bg-background px-3 py-2 text-[12px] leading-[17px] text-muted">Karyawan selalu bisa melihat datanya sendiri — dan bisa minta daftar siapa saja yang pernah membuka datanya.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
