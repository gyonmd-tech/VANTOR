'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { addDays, EMPLOYMENT_TYPES } from '@vantor/contracts';
import { AiMark } from '@/components/brand';
import { useHydrated } from '@/features/auth/use-me';
import { useAgenda, useAttendanceDays, useAttendanceSeries, useEmployees, useHrLookups, useHrRequests } from '../data';
import { daysBetween, fmtDate, initialsOf, avatarColor } from '../format';
import { Donut, KpiTile, PreviewBanner, Sparkline, tone } from '../ui';

const AGENDA_COLOR = { ULTAH: '#A16207', KONTRAK: '#D93A3A', PERCOBAAN: '#2F6FE4', LIBUR: '#5B6270', PERIODE: '#A35F00', DOKUMEN: '#A35F00' } as const;
const AGENDA_LINK = { KONTRAK: '/hrd/karyawan', PERCOBAAN: '/hrd/karyawan', PERIODE: '/hrd/rekap', LIBUR: '/hrd/pengaturan', ULTAH: null, DOKUMEN: '/hrd/karyawan' } as const;

export function HrdHome() {
  const hydrated = useHydrated();
  const lookups = useHrLookups();
  const today = lookups.data?.today ?? '';
  const employees = useEmployees();
  const days = useAttendanceDays(today);
  const waiting = useHrRequests({ status: 'MENUNGGU' });
  const series = useAttendanceSeries(today ? addDays(today, -29) : '', today);
  const agenda = useAgenda(30);

  const stats = useMemo(() => {
    const ds = days.data ?? [];
    const count = (s: string[]) => ds.filter((d) => s.includes(d.status)).length;
    const came = ds.filter((d) => ['HADIR', 'BERLANGSUNG', 'TERLAMBAT', 'PULANG_CEPAT', 'LUPA_PULANG'].includes(d.status));
    return { in: came.length, late: came.filter((d) => d.lateMinutes > 0).length, missing: count(['BELUM_ABSEN']), leave: count(['CUTI', 'SAKIT', 'IZIN']), later: count(['BELUM_MULAI', 'LIBUR']) };
  }, [days.data]);

  const emps = employees.data ?? [];
  const byType = (Object.keys(EMPLOYMENT_TYPES) as (keyof typeof EMPLOYMENT_TYPES)[]).map((k, i) => ({ label: EMPLOYMENT_TYPES[k], value: emps.filter((e) => e.employmentType === k).length, color: [tone.ink, tone.lime, tone.amber, tone.ai][i]! }));
  const soon = emps.filter((e) => e.contract && e.contract.end >= today && daysBetween(today, e.contract.end) <= 30).sort((a, b) => a.contract!.end.localeCompare(b.contract!.end));
  const scheduled = stats.in + stats.missing;
  const w = waiting.data ?? [];
  const birthdays = (agenda.data ?? []).filter((a) => a.kind === 'ULTAH' && daysBetween(today, a.date) <= 7);
  const pts = series.data ?? [];
  // At most three birthdays, so contract and period deadlines stay visible.
  const agendaShown = (agenda.data ?? []).filter((a, i, all) => a.kind !== 'ULTAH' || all.slice(0, i).filter((x) => x.kind === 'ULTAH').length < 3).slice(0, 8);
  const rate = pts.length ? pts.reduce((a, p) => a + p.onTime + p.late, 0) / Math.max(1, pts.reduce((a, p) => a + p.scheduled, 0)) : 0;
  // The clock is read only in the browser (Next prerenders client components without a request time).
  const hour = hydrated ? new Date().getHours() : null;
  const greet = hour === null ? 'Halo' : hour < 11 ? 'Selamat pagi' : hour < 15 ? 'Selamat siang' : hour < 18 ? 'Selamat sore' : 'Selamat malam';

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs text-muted">{today ? fmtDate(today) : ''}</p>
          <h1 className="text-2xl leading-8 font-semibold">{greet}, Bu Rini</h1>
          <p className="mt-0.5 text-sm text-muted" data-testid="hrd-summary">
            {employees.isLoading || days.isLoading ? (
              'Menghitung…'
            ) : (
              <>
                {stats.in} orang sudah masuk, <span className="font-semibold text-danger">{stats.missing} belum absen</span>, dan ada <b className="text-foreground">{w.length} pengajuan</b> yang menunggu.
              </>
            )}
          </p>
        </div>
        <PreviewBanner />
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-[1.15fr_1.1fr_1fr_1fr_1.15fr]">
        <KpiTile tone="ink" label="Karyawan aktif" value={emps.length || '—'} testId="kpi-active" href="/hrd/karyawan" aside={<span className="rounded-full bg-[#C6EA1E] px-2 py-px text-[11px] font-semibold text-[#0F141B]">▲ 3</span>} chart={<Sparkline values={[112, 114, 115, 115, 118, 117, 120, 121, 123, 125, 126, 128]} color="#C6EA1E" />} />
        <KpiTile tone="green" label="Hadir hari ini" value={stats.in} unit={`/ ${scheduled || '—'}`} footer={`${stats.late} telat · ${stats.missing} belum`} testId="kpi-present" href="/hrd/kehadiran" />
        <KpiTile
          tone="amber"
          label="Menunggu jawaban"
          value={w.length}
          href="/hrd/cuti"
          footer={
            <span className="flex flex-wrap gap-1">
              {(['CUTI', 'LEMBUR', 'TUKAR', 'KOREKSI'] as const).map((k) => {
                const n = w.filter((r) => r.kind === k).length;
                return n ? (
                  <span key={k} className="rounded-full bg-surface/70 px-1.5">
                    {n} {k === 'CUTI' ? 'cuti' : k === 'LEMBUR' ? 'lembur' : k === 'TUKAR' ? 'tukar' : 'koreksi'}
                  </span>
                ) : null;
              })}
            </span>
          }
        />
        <KpiTile tone="red" label="Kontrak habis ≤ 30 hari" value={soon.length} href="/hrd/karyawan" footer={soon[0] ? <>paling dekat: <b className="text-foreground">{soon[0].name.split(' ')[0]} · {fmtDate(soon[0].contract!.end, { short: true, today })}</b></> : 'aman'} />
        <KpiTile
          tone="hr"
          label="Ulang tahun minggu ini 🎂"
          value={
            <span className="flex">
              {birthdays.slice(0, 4).map((b, i) => {
                const name = b.title.replace('Ulang tahun ', '');
                return (
                  <span key={b.title} title={name} className="flex h-[34px] w-[34px] items-center justify-center rounded-full border-2 border-hr-soft text-[11px] font-semibold" style={{ background: avatarColor(name), marginLeft: i ? -8 : 0 }}>
                    {initialsOf(name)}
                  </span>
                );
              })}
              {birthdays.length === 0 ? <span className="text-base font-normal text-muted">tidak ada</span> : null}
            </span>
          }
          footer={birthdays[0] ? `${birthdays[0].title.replace('Ulang tahun ', '').split(' ')[0]} ${daysBetween(today, birthdays[0].date) === 0 ? 'hari ini' : daysBetween(today, birthdays[0].date) === 1 ? 'besok' : fmtDate(birthdays[0].date, { short: true, today })}` : ''}
        />
      </div>

      <div className="grid gap-3 xl:grid-cols-[1.65fr_1fr]">
        <div className="flex min-w-0 flex-col gap-3">
          <section aria-label="Kehadiran 30 hari" className="rounded-tile bg-surface p-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-sm font-semibold">Kehadiran 30 hari terakhir</span>
              <span className="text-xs text-muted">rata-rata {(rate * 100).toFixed(1).replace('.', ',')}% hadir</span>
              <span className="ml-auto flex gap-3 text-[11px] text-muted">
                {[
                  ['#7DB213', 'tepat'],
                  ['#F2B93B', 'telat'],
                  ['#D93A3A', 'alpa'],
                ].map(([c, l]) => (
                  <span key={l} className="flex items-center gap-1">
                    <span aria-hidden className="h-2 w-2 rounded-sm" style={{ background: c }} />
                    {l}
                  </span>
                ))}
              </span>
            </div>
            <div className="relative mt-3 flex h-36 items-end gap-[2px] border-b border-border sm:gap-1" role="img" aria-label={`Kehadiran 30 hari, rata-rata ${(rate * 100).toFixed(1)} persen`}>
              {pts.map((p) => {
                const tot = Math.max(1, p.scheduled);
                const shown = p.scheduled ? Math.max(0.25, p.scheduled / Math.max(...pts.map((x) => x.scheduled))) : 0.05;
                return (
                  <span key={p.date} title={`${fmtDate(p.date, { short: true, today })} · ${p.onTime} tepat, ${p.late} telat, ${p.absent} alpa`} className="flex min-w-0 flex-1 flex-col-reverse overflow-hidden rounded-t" style={{ height: `${shown * 100}%`, outline: p.date === today ? '2px solid var(--color-primary)' : undefined }}>
                    <span style={{ height: `${(p.onTime / tot) * 100}%`, background: '#7DB213' }} />
                    <span style={{ height: `${(p.late / tot) * 100}%`, background: '#F2B93B' }} />
                    <span style={{ height: `${(p.absent / tot) * 100}%`, background: '#D93A3A' }} />
                  </span>
                );
              })}
            </div>
            <div className="mt-1 flex justify-between font-mono text-[10px] text-muted">
              {pts.filter((_, i) => i % 7 === 0 || i === pts.length - 1).map((p) => (
                <span key={p.date}>{fmtDate(p.date, { short: true, today })}</span>
              ))}
            </div>
          </section>
          <div className="grid gap-3 md:grid-cols-[1fr_1.15fr]">
            <section aria-label="Komposisi" className="flex flex-col gap-2.5 rounded-tile bg-surface p-4">
              <span className="text-sm font-semibold">Komposisi karyawan</span>
              <div className="flex items-center gap-3.5">
                <Donut parts={byType} center={emps.length} size={96} />
                <ul className="flex flex-1 flex-col gap-1 text-xs">
                  {byType.map((p) => (
                    <li key={p.label} className="flex items-center gap-2">
                      <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />
                      <span className="flex-1">{p.label}</span>
                      <b>{p.value}</b>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
            <section aria-label="Tanya AI" className="flex flex-col gap-2 rounded-tile bg-[linear-gradient(160deg,#4338CA,#2A2190)] p-4 text-white">
              <span className="flex items-center gap-2 font-semibold">
                <AiMark size={22} />
                Tanya Vantor AI
              </span>
              {['Siapa yang paling sering telat bulan ini?', 'Kontrak siapa saja yang habis sebelum Februari?', 'Berapa jam lembur gudang dibanding bulan lalu?'].map((q) => (
                <Link key={q} href={`/assistant?q=${encodeURIComponent(q)}`} className="rounded-xl bg-white/12 px-2.5 py-2 text-[12.5px] hover:bg-white/20">
                  {q}
                </Link>
              ))}
            </section>
          </div>
        </div>

        <section aria-label="Agenda HR" className="flex min-w-0 flex-col gap-2.5 rounded-tile bg-surface p-4">
          <div className="flex items-center">
            <span className="text-sm font-semibold">Agenda HR</span>
            <span className="ml-auto text-xs text-muted">30 hari ke depan</span>
          </div>
          {(agenda.data ?? []).length === 0 ? <p className="text-xs text-muted">Tidak ada agenda.</p> : null}
          <ul className="flex flex-col gap-2.5" data-testid="agenda">
            {agendaShown.map((a) => {
              const href = AGENDA_LINK[a.kind];
              const c = AGENDA_COLOR[a.kind];
              return (
                <li key={`${a.kind}-${a.title}-${a.date}`} className="flex items-start gap-3">
                  <span className="w-[46px] shrink-0 rounded-xl py-1.5 text-center" style={{ background: `${c}14`, boxShadow: `inset 0 3px 0 ${c}` }}>
                    <span className="block text-base leading-[18px] font-semibold">{Number(a.date.slice(8))}</span>
                    <span className="block text-[10px] uppercase">{fmtDate(a.date).split(' ')[1]}</span>
                  </span>
                  <span className="min-w-0 flex-1 pt-0.5">
                    <span className="block truncate font-semibold">{a.title}</span>
                    <span className={a.urgent ? 'block text-xs font-medium text-danger' : 'block text-xs text-muted'}>{a.detail}</span>
                  </span>
                  {href ? (
                    <Link href={href} className="shrink-0 rounded-full bg-background px-2.5 py-1 text-[11.5px] font-semibold">
                      Buka
                    </Link>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
