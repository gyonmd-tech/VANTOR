'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import { addDays, HR_ROLES, SENSITIVE_KINDS, weekday, type SensitiveKind } from '@vantor/contracts';
import { Dropdown } from '@/components/dropdown';
import { SearchInput } from '@/components/kit';
import { useAccessLog, useAccessResolutions, useHrLookups, useResolveAccess } from '../data';
import { avatarColor, dayName, daysBetween, fmtDate, initialsOf } from '../format';
import { KpiTile, PreviewBanner } from '../ui';
import { IconAlertCircle, IconArrowRight, IconCheck, IconCheckCircle, IconDownload, IconEye, IconInfo, IconLock, IconMail, IconPeople, IconShield } from '@/components/icons';

type Filter = 'semua' | 'tidak-biasa' | 'ekspor' | 'tanpa-alasan';
const KIND_COLOR: Record<SensitiveKind, string> = { NIK: '#2F6FE4', REKENING: '#A16207', GAJI: '#6447B5', KESEHATAN: '#BE185D', KOLOM: '#4338CA', EKSPOR: '#0F141B' };
const CARD = 'rounded-tile bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.05)]';

export function LogAksesView() {
  const lookups = useHrLookups();
  const today = lookups.data?.today ?? '';
  const log = useAccessLog();
  const res = useAccessResolutions();
  const resolve = useResolveAccess();
  const [filter, setFilter] = useState<Filter>('semua');
  const [kind, setKind] = useState<SensitiveKind | ''>('');
  const [q, setQ] = useState('');
  const rows = log.data ?? [];
  const resolved = new Map((res.data ?? []).map((r) => [r.id, r]));
  const open = rows.filter((r) => r.unusual && !resolved.has(r.id));
  const needle = q.trim().toLowerCase();
  const shown = rows.filter((r) => (filter === 'semua' || (filter === 'tidak-biasa' && r.unusual) || (filter === 'ekspor' && r.kind === 'EKSPOR') || (filter === 'tanpa-alasan' && !r.reason)) && (!kind || r.kind === kind) && (!needle || `${r.actorName} ${r.subject}`.toLowerCase().includes(needle)));
  const actors = [...new Set(rows.map((r) => r.actorName))];
  const topActor = actors.map((a) => [a, rows.filter((r) => r.actorName === a).length] as const).sort((a, b) => b[1] - a[1])[0];
  const days = today ? Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)) : [];
  const perDay = days.map((d) => ({ d, n: rows.filter((r) => r.at.slice(0, 10) === d).length, bad: rows.some((r) => r.unusual && r.at.slice(0, 10) === d) }));
  const maxDay = Math.max(1, ...perDay.map((x) => x.n));
  const byKind = (Object.keys(SENSITIVE_KINDS) as SensitiveKind[])
    .map((k) => ({ k, n: rows.filter((r) => r.kind === k).length }))
    .filter((x) => x.n)
    .sort((a, b) => b.n - a.n);
  const maxKind = Math.max(1, ...byKind.map((x) => x.n));
  const alert = open[0];
  const FILTERS: [Filter, string, number, string][] = [
    ['semua', 'Semua', rows.length, '#5B6270'],
    ['tidak-biasa', 'Tidak biasa', rows.filter((r) => r.unusual).length, '#D93A3A'],
    ['ekspor', 'Ekspor', rows.filter((r) => r.kind === 'EKSPOR').length, '#0F141B'],
    ['tanpa-alasan', 'Tanpa alasan', rows.filter((r) => !r.reason).length, '#E0A21F'],
  ];
  const dayLabel = (d: string) => {
    const n = today ? daysBetween(d, today) : 0;
    return n === 0 ? 'Hari ini' : n === 1 ? 'Kemarin' : `${dayName(weekday(d))}, ${fmtDate(d, { short: true, today })}`;
  };
  const groups = [...new Set(shown.map((r) => r.at.slice(0, 10)))].sort((a, b) => b.localeCompare(a));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">HRD › Pengaturan › Akses data sensitif</p>
          <h1 className="text-[22px] leading-[30px] font-semibold">Siapa membuka data sensitif</h1>
          <p className="flex items-center gap-1.5 text-[12.5px] text-muted">
            <IconLock size={13} />
            Setiap kali NIK, rekening, atau kolom sensitif dibuka tanpa samaran, tercatat di sini. Catatan disimpan 2 tahun dan tidak bisa dihapus siapa pun.
          </p>
        </div>
        <PreviewBanner />
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile
          tone="ink"
          icon={<IconEye size={14} />}
          label="Dibuka 7 hari terakhir"
          value={rows.length}
          unit="kali"
          testId="kpi-opened"
          chart={
            <div className="flex items-end gap-1" aria-hidden>
              {perDay.map((x) => (
                <span key={x.d} className="flex flex-1 flex-col items-center gap-0.5" title={`${dayLabel(x.d)}: ${x.n} kali`}>
                  <span className="flex h-7 w-full items-end overflow-hidden rounded-[4px] bg-white/10">
                    <span className="w-full rounded-[4px]" style={{ height: `${x.n ? Math.max(14, (x.n / maxDay) * 100) : 0}%`, background: x.bad ? '#FF6B6B' : '#C6EA1E' }} />
                  </span>
                  <span className={clsx('text-[9.5px] leading-3', x.d === today ? 'font-bold text-white' : 'text-white/60')}>{dayName(weekday(x.d)).slice(0, 2)}</span>
                </span>
              ))}
            </div>
          }
        />
        <KpiTile
          tone="white"
          icon={<IconPeople size={14} />}
          label="Orang yang membuka"
          value={actors.length}
          unit="orang"
          chart={
            <span className="flex items-center gap-2">
              <span className="flex -space-x-2">
                {actors.slice(0, 5).map((a) => (
                  <span key={a} title={a} className="flex h-8 w-8 items-center justify-center rounded-full text-[10.5px] font-semibold text-[#0F141B] ring-2 ring-surface" style={{ background: avatarColor(a) }}>
                    {initialsOf(a)}
                  </span>
                ))}
              </span>
              {topActor ? (
                <span className="min-w-0 text-[11px] text-muted">
                  paling sering: <b className="text-foreground">{topActor[0].split(' ')[0]}</b> ({topActor[1]}×)
                </span>
              ) : null}
            </span>
          }
        />
        <KpiTile tone="red" icon={<IconAlertCircle size={14} />} label="Akses tidak biasa" value={open.length} unit={open.length ? 'perlu dicek' : 'semua sudah dicek'} footer={open.length ? 'mis. di luar jam kerja atau data orang di luar timnya' : `${rows.filter((r) => r.unusual).length} sudah ditindaklanjuti`} />
        <KpiTile tone="hr" icon={<IconDownload size={14} />} label="Ekspor berisi data sensitif" value={rows.filter((r) => r.kind === 'EKSPOR').length} unit="file" footer="keduanya untuk laporan resmi" />
      </div>

      <div className="grid items-start gap-3 2xl:grid-cols-[minmax(0,1fr)_360px]">
        <section aria-label="Catatan akses" className={clsx(CARD, 'flex min-w-0 flex-col overflow-hidden')}>
          <div className="flex flex-wrap items-center gap-2 border-b border-surface-2 px-3 py-2.5">
            <span className="flex flex-wrap items-center gap-1" role="group" aria-label="Saring catatan">
              {FILTERS.map(([k, l, n, c]) => (
                <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={clsx('flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition', filter === k ? 'bg-primary text-primary-foreground' : 'text-muted hover:bg-background hover:text-foreground')}>
                  {l}
                  <span className={clsx('tabular rounded-full px-1.5 text-[10.5px] leading-4', filter === k ? 'bg-white/15' : 'bg-surface-2')} style={filter !== k && k !== 'semua' && n ? { background: `${c}1F`, color: c } : undefined}>
                    {n}
                  </span>
                </button>
              ))}
            </span>
            <span className="flex-1" />
            <SearchInput label="Cari nama" placeholder="Cari pembuka atau pemilik data" value={q} onChange={(e) => setQ(e.target.value)} className="h-10 w-64 max-w-full" />
            <Dropdown variant="filter" prefix="Data" label="Jenis data" value={kind} onChange={(v) => setKind(v as SensitiveKind | '')} placeholder="Semua" options={[{ value: '', label: 'Semua' }, ...(Object.keys(SENSITIVE_KINDS) as SensitiveKind[]).map((k) => ({ value: k, label: SENSITIVE_KINDS[k] }))]} />
          </div>
          <div className="scroll-fancy overflow-x-auto">
            <table className="w-full min-w-[860px] border-separate border-spacing-0 text-[12.5px]">
              <thead>
                <tr className="text-left text-[11px] font-semibold tracking-wide text-muted">
                  {['JAM', 'SIAPA', 'DATA YANG DIBUKA', 'MILIK', 'ALASAN', 'DARI'].map((h, i) => (
                    <th key={h} className={clsx('border-b border-surface-2 bg-background/60 py-2.5', i === 0 || i === 5 ? 'px-4' : 'px-2')}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => {
                  const list = shown.filter((r) => r.at.slice(0, 10) === g);
                  return (
                    <Fragment key={g}>
                      <tr>
                        <td colSpan={6} className="border-b border-surface-2 bg-background/40 px-4 py-1.5 text-[11px] font-semibold text-muted">
                          {dayLabel(g)} <span className="font-normal">· {list.length} catatan</span>
                        </td>
                      </tr>
                      {list.map((r) => {
                        const done = resolved.get(r.id);
                        const flagged = r.unusual && !done;
                        const td = clsx('border-b border-surface-2 transition-colors', !flagged && 'group-hover:bg-background');
                        return (
                          <tr key={r.id} className={clsx('group', flagged && 'bg-danger-soft/40 shadow-[inset_3px_0_0_var(--color-danger)]')} data-testid="access-row">
                            <td className={clsx(td, 'px-4 py-2.5 font-mono text-[12px] font-semibold')}>{r.at.slice(11, 16).replace(':', '.')}</td>
                            <td className={clsx(td, 'px-2 py-2.5')}>
                              <span className="flex items-center gap-2.5">
                                <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-[#0F141B]" style={{ background: avatarColor(r.actorName) }}>
                                  {initialsOf(r.actorName)}
                                </span>
                                <span className="min-w-0">
                                  <span className="block font-semibold">{r.actorName}</span>
                                  <span className="block text-[11px] text-muted">{HR_ROLES[r.actorRole]}</span>
                                </span>
                              </span>
                            </td>
                            <td className={clsx(td, 'px-2 py-2.5')}>
                              <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap" style={r.kind === 'EKSPOR' ? { background: '#0F141B', color: '#fff' } : { background: `${KIND_COLOR[r.kind]}1A` }}>
                                {r.kind === 'EKSPOR' ? <IconDownload size={11} /> : <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: KIND_COLOR[r.kind] }} />}
                                {SENSITIVE_KINDS[r.kind]}
                              </span>
                            </td>
                            <td className={clsx(td, 'px-2 py-2.5 font-medium')}>{r.subject}</td>
                            <td className={clsx(td, 'max-w-[240px] px-2 py-2.5 text-xs')}>
                              {r.reason ? (
                                <span className={r.unusual ? 'text-danger' : 'text-muted'}>“{r.reason}”</span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning">
                                  <IconAlertCircle size={11} /> tidak diisi
                                </span>
                              )}
                              {r.unusual ? <span className="mt-0.5 block text-[11px] font-semibold text-danger">{r.unusual}</span> : null}
                            </td>
                            <td className={clsx(td, 'px-4 py-2.5 text-[11.5px] text-muted')}>
                              {r.from}
                              {done ? (
                                <span className="mt-1 flex w-fit items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[10.5px] font-semibold text-success">
                                  <IconCheck size={11} /> {done.action === 'WAJAR' ? 'ditandai wajar' : done.action === 'CABUT' ? 'akses dicabut sementara' : 'sudah ditanyakan'}
                                </span>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </Fragment>
                  );
                })}
                {shown.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-muted">
                      <span className="flex flex-col items-center gap-2">
                        <IconCheckCircle size={22} className="text-success" />
                        Tidak ada catatan yang cocok.
                      </span>
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <p className="flex items-center gap-1.5 border-t border-surface-2 px-4 py-2.5 text-[11.5px] text-muted">
            <IconInfo size={13} className="shrink-0" />
            {shown.length} dari {rows.length} catatan · baris merah = akses tidak biasa yang belum dicek
          </p>
        </section>

        <aside className="grid gap-3 md:grid-cols-2 md:items-start 2xl:flex 2xl:flex-col 2xl:items-stretch">
          {alert ? (
            <section aria-label="Perlu dicek" className="overflow-hidden rounded-tile bg-surface shadow-[0_0_0_2px_var(--color-danger),0_10px_24px_rgb(217_58_58/0.12)]">
              <p className="flex items-center gap-2 bg-danger px-4 py-3 text-white">
                <IconAlertCircle size={16} />
                <b>Perlu dicek</b>
                <span className="ml-auto text-xs opacity-85">
                  {fmtDate(alert.at.slice(0, 10), { short: true, today })} · {alert.at.slice(11, 16).replace(':', '.')}
                </span>
              </p>
              <div className="flex flex-col gap-3 px-4 py-3.5">
                <div className="flex items-start gap-2.5">
                  <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-[#0F141B]" style={{ background: avatarColor(alert.actorName) }}>
                    {initialsOf(alert.actorName)}
                  </span>
                  <p className="text-sm leading-5">
                    <b>{alert.actorName}</b> <span className="text-muted">({HR_ROLES[alert.actorRole]})</span> membuka <b>{SENSITIVE_KINDS[alert.kind]}</b> milik <b>{alert.subject}</b>: <span className="text-danger">{alert.unusual}</span>.
                  </p>
                </div>
                <p className="rounded-xl bg-background px-3 py-2 text-xs text-muted">Alasan yang diisi: “{alert.reason ?? '—'}”</p>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => resolve.mutate({ id: alert.id, action: 'TANYA' })} className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-primary px-3 text-[12.5px] font-semibold text-primary-foreground transition hover:-translate-y-px hover:shadow-card">
                    <IconMail size={13} />
                    Tanya {alert.actorName.split(' ')[0]}
                  </button>
                  <button type="button" onClick={() => resolve.mutate({ id: alert.id, action: 'CABUT' })} className="flex h-9 items-center gap-1.5 rounded-full bg-danger-soft px-3 text-[12.5px] font-semibold text-danger transition hover:-translate-y-px hover:shadow-card">
                    <IconLock size={13} />
                    Cabut akses sementara
                  </button>
                </div>
                <button type="button" onClick={() => resolve.mutate({ id: alert.id, action: 'WAJAR' })} className="flex items-center gap-1 self-start rounded-full px-2 py-1 text-xs font-medium text-muted transition hover:bg-background hover:text-foreground">
                  <IconCheck size={12} />
                  Tandai wajar
                </button>
                {open.length > 1 ? <p className="text-[11px] text-muted">+{open.length - 1} akses tidak biasa lainnya di tabel (baris merah).</p> : null}
              </div>
            </section>
          ) : (
            <section className="flex items-center gap-2.5 rounded-tile bg-success-soft px-4 py-3.5 text-sm text-success" data-testid="no-alerts">
              <IconCheckCircle size={18} className="shrink-0" />
              Tidak ada akses tidak biasa yang belum dicek.
            </section>
          )}
          <section aria-label="Jenis data yang dibuka" className={clsx(CARD, 'flex flex-col gap-2 p-4')}>
            <p className="flex items-center text-sm font-semibold">
              Jenis data yang dibuka
              <span className="ml-auto text-[11px] font-normal text-muted">7 hari</span>
            </p>
            {byKind.map(({ k, n }) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(kind === k ? '' : k)} className={clsx('grid grid-cols-[minmax(0,7rem)_1fr_24px] items-center gap-2 rounded-lg px-1.5 py-1 text-left text-xs transition', kind === k ? 'bg-lime-tint' : 'hover:bg-background')} title="Klik untuk menyaring tabel">
                <span className="flex items-center gap-1.5 truncate">
                  <span aria-hidden className="h-2 w-2 shrink-0 rounded-sm" style={{ background: KIND_COLOR[k] }} />
                  {SENSITIVE_KINDS[k]}
                </span>
                <span className="h-2 overflow-hidden rounded-full bg-surface-2">
                  <span className="block h-2 rounded-full" style={{ width: `${(n / maxKind) * 100}%`, background: KIND_COLOR[k] }} />
                </span>
                <b className="tabular text-right">{n}</b>
              </button>
            ))}
            {!byKind.length ? <p className="text-xs text-muted">Belum ada catatan.</p> : null}
          </section>
          <section className={clsx(CARD, 'flex flex-col gap-2.5 p-4')}>
            <p className="flex items-center text-sm font-semibold">
              Siapa boleh lihat apa
              <Link href="/hrd/pengaturan?bagian=akses" className="group ml-auto flex items-center gap-0.5 rounded-full px-2 py-1 text-xs font-semibold transition hover:bg-background">
                Ubah <IconArrowRight size={13} className="transition group-hover:translate-x-0.5" />
              </Link>
            </p>
            {[
              ['Manajer HRD', 'membuka langsung', 'bg-success-soft text-success'],
              ['Staf HRD & Keuangan', 'wajib menulis alasan', 'bg-warning-soft text-warning'],
              ['Atasan & peran lain', 'selalu tersamar', 'bg-background text-muted'],
            ].map(([r, a, c]) => (
              <p key={r} className="flex items-center gap-2 text-[12.5px]">
                <IconShield size={14} className="shrink-0 text-muted" />
                <span className="flex-1">{r}</span>
                <span className={clsx('rounded-full px-2 py-0.5 text-[11px] font-semibold', c)}>{a}</span>
              </p>
            ))}
            <p className="rounded-xl bg-background px-3 py-2 text-[12px] leading-[17px] text-muted">Karyawan selalu bisa melihat datanya sendiri — dan bisa minta daftar siapa saja yang pernah membuka datanya.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
