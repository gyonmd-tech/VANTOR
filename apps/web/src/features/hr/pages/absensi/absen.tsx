'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useState } from 'react';
import { fmtHm, hm, shiftWindow, weekday } from '@vantor/contracts';
import { Input } from '@/components/ui';
import { useHrLookups, useMyDays, useMyEmployee, useMyToday, useResetToday, useSyncQueued, useTap, type TapResult } from '../../data';
import { minuteOfDay, useNowMinute } from '../../clock';
import { avatarColor, dayName, fmtDate, initialsOf } from '../../format';
import { PhoneScreen } from './shell';
import { IconCamera, IconCheck, IconFingerprint, IconHome, IconLeaf, IconRefresh, IconSun, IconUser, IconWifiOff } from '@/components/icons';

type Sim = { loc: 'toko' | 'jauh'; face: 'cocok' | 'buram'; net: 'ada' | 'tidak' };

export function AbsenView() {
  const lookups = useHrLookups();
  const me = useMyEmployee();
  const today = useMyToday();
  const tap = useTap();
  const sync = useSyncQueued();
  const reset = useResetToday();
  const nowEpoch = useNowMinute();
  const now = nowEpoch === null ? null : minuteOfDay(nowEpoch);
  const month = lookups.data?.today.slice(0, 7) ?? '';
  const days = useMyDays(month ? `${month}-01` : '', lookups.data?.today ?? '');
  const [sim, setSim] = useState<Sim>({ loc: 'toko', face: 'cocok', net: 'ada' });
  const [result, setResult] = useState<TapResult | null>(null);
  const [reasonOpen, setReasonOpen] = useState(false);
  const [reason, setReason] = useState('');

  const e = me.data;
  const t = today.data;
  const branch = lookups.data?.branches.find((b) => b.id === e?.branchId);
  const shift = t?.shift ?? null;
  const ins = (t?.events ?? []).filter((x) => x.kind === 'IN').sort((a, b) => a.at.localeCompare(b.at));
  const outs = (t?.events ?? []).filter((x) => x.kind === 'OUT').sort((a, b) => a.at.localeCompare(b.at));
  const inEv = ins[0];
  const outEv = outs[outs.length - 1];
  const queued = (t?.events ?? []).some((x) => x.queued);
  const phase: 'libur' | 'masuk' | 'pulang' | 'selesai' = !shift ? 'libur' : !inEv ? 'masuk' : !outEv ? 'pulang' : 'selesai';
  const w = shift ? shiftWindow(shift) : null;
  const atHm = (iso?: string) => (iso ? iso.slice(11, 16).replace(':', '.') : '');
  const late = t?.day.lateMinutes ?? 0;
  const headline = (() => {
    if (!t || now === null) return ' ';
    if (phase === 'libur') return 'Hari ini kamu libur. Selamat istirahat!';
    if (phase === 'masuk') {
      const left = w!.start - now;
      if (now >= w!.end) return `Shift ${fmtHm(w!.start)}–${fmtHm(w!.end)} sudah lewat dan belum ada absen. Kalau tadi masuk, ajukan koreksi dari Riwayat.`;
      return left > 0 ? `Shift kamu mulai ${fmtHm(w!.start)} — ${left >= 60 ? `${Math.floor(left / 60)} jam ${left % 60} menit` : `${left} menit`} lagi` : `Shift kamu sudah mulai ${fmtHm(w!.start)} — absen sekarang, ya`;
    }
    if (phase === 'pulang') return late ? `Kamu masuk ${atHm(inEv!.at)}, telat ${late} menit. Selamat bekerja!` : `Kamu masuk ${atHm(inEv!.at)} — tepat waktu. Selamat bekerja!`;
    return `Sudah pulang ${atHm(outEv!.at)}. Terima kasih, sampai besok!`;
  })();

  const doTap = (outsideReason?: string) => {
    if (!branch || phase === 'libur' || phase === 'selesai') return;
    const position = sim.loc === 'toko' ? { lat: branch.lat + 0.0002, lng: branch.lng } : { lat: branch.lat + 0.00306, lng: branch.lng };
    tap.mutate({ kind: phase === 'masuk' ? 'IN' : 'OUT', ctx: { position, faceScore: sim.face === 'cocok' ? 0.96 : 0.58, online: sim.net === 'ada', outsideReason, attempt: result && !result.ok && result.problem === 'FACE' ? result.attempt : 1 } }, { onSuccess: (r) => (setResult(r), setReasonOpen(false), setReason('')) });
  };

  const monthDays = (days.data ?? []).filter((d) => !['LIBUR', 'BELUM_MULAI'].includes(d.status) && d.date < (lookups.data?.today ?? ''));
  const present = monthDays.filter((d) => ['HADIR', 'TERLAMBAT', 'PULANG_CEPAT', 'LUPA_PULANG'].includes(d.status)).length;
  const lateCount = monthDays.filter((d) => d.lateMinutes > 0).length;
  const problem = result && !result.ok ? result : null;
  const tint = problem?.problem === 'OUTSIDE' ? '#FBF0D9' : problem?.problem === 'FACE' ? '#FBEAEA' : '#EEF6D6';

  // ── Problem screens ─────────────────────────────────────────────────────────────────────
  if (problem?.problem === 'OUTSIDE')
    return (
      <PhoneScreen tint={tint} label="Absen di luar lokasi">
        <TopBar name={e?.name} clock={now} sub={shift ? `shift ${shift.name.toLowerCase()} ${fmtHm(w!.start)}` : ''} />
        <div className="relative h-[280px] overflow-hidden rounded-[28px] bg-surface shadow-[0_8px_24px_rgb(15_20_27/0.06)]" data-testid="outside-map">
          <div className="absolute inset-0 opacity-80 [background-image:linear-gradient(var(--color-surface-2)_1px,transparent_1px),linear-gradient(90deg,var(--color-surface-2)_1px,transparent_1px)] [background-size:28px_28px]" />
          <div className="absolute top-[132px] left-[30px] h-3.5 w-[300px] -rotate-12 rounded bg-surface-2" />
          <div className="absolute top-0 left-[150px] h-full w-3.5 rounded bg-surface-2" />
          <div className="absolute top-[70px] left-[62px] h-[130px] w-[130px] rounded-full border-2 border-dashed border-accent-hover bg-accent-hover/15" />
          <span className="absolute top-[115px] left-[113px] flex h-7 w-7 items-center justify-center rounded-full bg-primary text-xs font-bold text-[#C6EA1E]">T</span>
          <span className="absolute top-[206px] left-[70px] rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold shadow">
            {branch?.name} · {problem.radiusM} m
          </span>
          <svg className="absolute inset-0" width="100%" height="100%" aria-hidden>
            <path d="M127 129 L278 72" stroke="#A35F00" strokeWidth="2" strokeDasharray="5 5" />
          </svg>
          <span className="absolute top-[78px] left-[190px] rounded-full bg-surface px-2 py-0.5 text-xs font-bold text-warning shadow">{problem.distanceM} m</span>
          <span className="absolute top-[60px] left-[266px] h-6 w-6 animate-ping rounded-full bg-info/40" />
          <span className="absolute top-[60px] left-[266px] h-6 w-6 rounded-full border-[3px] border-surface bg-info shadow" />
          <span className="absolute top-[90px] left-[260px] text-[11px] font-semibold text-info">Kamu</span>
        </div>
        <div>
          <h1 className="text-[22px] leading-7 font-semibold">
            Kamu masih {problem.distanceM} m dari {problem.branchName}
          </h1>
          <p className="mt-1.5 text-sm leading-5 text-muted">Absen dari HP hanya bisa di sekitar toko. Kalau kamu memang sedang tugas di luar, bilang saja.</p>
        </div>
        {reasonOpen ? (
          <form
            className="flex flex-col gap-2 rounded-[20px] bg-surface p-3.5"
            onSubmit={(ev) => {
              ev.preventDefault();
              doTap(reason);
            }}
          >
            <label className="text-xs text-muted" htmlFor="outside-reason">
              Sedang di mana? (dicek atasan)
            </label>
            <Input id="outside-reason" value={reason} onChange={(ev) => setReason(ev.target.value)} placeholder="mis. antar barang ke pelanggan" />
            <div className="flex flex-wrap gap-1.5">
              {['Tugas kirim', 'Belanja stok', 'Rapat di pusat'].map((r) => (
                <button key={r} type="button" onClick={() => setReason(r)} className="rounded-full bg-background px-3 py-1 text-xs">
                  {r}
                </button>
              ))}
            </div>
            <button type="submit" disabled={reason.trim().length < 3 || tap.isPending} className="h-12 rounded-full bg-primary font-semibold text-primary-foreground disabled:opacity-40">
              Absen di luar lokasi
            </button>
          </form>
        ) : null}
        <div className="mt-auto flex flex-col gap-2">
          {!reasonOpen ? (
            <button type="button" onClick={() => setReasonOpen(true)} className="h-[54px] rounded-full bg-primary text-[15px] font-semibold text-primary-foreground">
              Absen di luar lokasi
              <span className="block text-[11px] font-normal text-white/70">isi alasan · dicek {e?.supervisorName?.split(' ')[0] ? `Bu ${e.supervisorName.split(' ')[0]}` : 'atasan'}</span>
            </button>
          ) : null}
          <button type="button" onClick={() => (setSim({ ...sim, loc: 'toko' }), setResult(null))} className="h-[46px] rounded-full bg-surface font-semibold">
            <IconRefresh size={15} /> Cek lokasi lagi
          </button>
          <p className="text-center text-xs text-muted">Lokasi terasa salah? Nyalakan GPS mode akurasi tinggi.</p>
        </div>
      </PhoneScreen>
    );

  if (problem?.problem === 'FACE')
    return (
      <PhoneScreen tint={tint} label="Wajah belum terbaca">
        <TopBar name={e?.name} clock={now} sub={shift ? `shift ${shift.name.toLowerCase()} ${fmtHm(w!.start)}` : ''} />
        <div className="relative h-[300px] overflow-hidden rounded-[28px] bg-[radial-gradient(circle_at_50%_40%,#2B3340,#0F141B_75%)]" data-testid="face-frame">
          <svg className="absolute top-[50px] left-1/2 -translate-x-1/2" width="140" height="190" viewBox="0 0 140 190" aria-hidden>
            <ellipse cx="70" cy="80" rx="58" ry="76" fill="none" stroke="#D93A3A" strokeWidth="3" strokeDasharray="10 8" />
            <ellipse cx="70" cy="82" rx="36" ry="46" fill="#5B627066" />
            <path d="M14 190 C 20 140, 120 140, 126 190" fill="#5B627066" />
          </svg>
          <span className="absolute inset-x-0 top-4 text-center text-xs text-white/70">kamera depan</span>
          <span className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-danger px-3 py-1 text-xs font-semibold whitespace-nowrap text-white">
            Percobaan {problem.attempt - 1} dari {problem.maxAttempts}
          </span>
        </div>
        <div>
          <h1 className="text-[22px] leading-7 font-semibold">Wajahnya belum terbaca jelas</h1>
          <p className="mt-1.5 text-sm leading-5 text-muted">Bukan salah kamu — biasanya karena cahaya. Coba ini dulu:</p>
        </div>
        <ul className="flex flex-col gap-1.5 text-sm">
          <li className="flex items-center gap-2.5 rounded-[14px] bg-surface px-3 py-2.5">
            <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-full bg-warning-soft text-warning">
              <IconSun size={16} />
            </span>
            Cari tempat yang lebih terang
          </li>
          <li className="flex items-center gap-2.5 rounded-[14px] bg-surface px-3 py-2.5">
            <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-full bg-info-soft text-info">
              <IconUser size={16} />
            </span>
            Lepas masker atau topi sebentar
          </li>
        </ul>
        <div className="mt-auto flex flex-col gap-2">
          <button type="button" onClick={() => doTap()} disabled={tap.isPending} className="h-[54px] rounded-full bg-accent text-base font-semibold text-accent-foreground shadow-[0_12px_28px_rgb(125_178_19/0.33)]">
            Foto ulang
          </button>
          <button type="button" onClick={() => (setSim({ ...sim, face: 'cocok' }), setResult(null))} className="text-xs text-muted underline">
            Batal
          </button>
          <p className="text-center text-xs leading-[17px] text-muted">
            Kalau di percobaan ke-3 wajah masih belum terbaca jelas, absen tetap dicatat
            <br />
            dan atasan yang mengecek fotonya.
          </p>
        </div>
      </PhoneScreen>
    );

  if (queued)
    return (
      <PhoneScreen tint="#EEF6D6" label="Absen tanpa sinyal">
        <TopBar name={e?.name} clock={now} sub={shift ? `shift ${shift.name.toLowerCase()} ${fmtHm(w!.start)}` : ''} />
        <div className="flex flex-col items-center gap-2.5 rounded-[28px] bg-primary p-6 text-center text-primary-foreground shadow-[0_18px_40px_rgb(15_20_27/0.2)]" data-testid="offline-card">
          <span className="flex h-[84px] w-[84px] items-center justify-center rounded-full bg-accent text-4xl text-accent-foreground">
            <IconCheck size={40} />
          </span>
          <span className="text-[22px] font-semibold">Absen kamu sudah tercatat</span>
          <span className="text-sm leading-5 text-white/80">
            {outEv?.queued ? 'Pulang' : 'Masuk'} pukul <b className="text-[#C6EA1E]">{atHm((outEv?.queued ? outEv : inEv)?.at)}</b> — jam ini yang dipakai,
            <br />
            bukan jam saat terkirim nanti.
          </span>
        </div>
        <div className="flex flex-col gap-3 rounded-[22px] bg-surface p-4">
          <div className="flex items-center gap-3">
            <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-xl bg-warning-soft text-warning">
              <IconWifiOff size={20} />
            </span>
            <span>
              <span className="block font-semibold">Belum terkirim — tidak ada sinyal</span>
              <span className="block text-[12.5px] text-muted">Terkirim otomatis begitu HP dapat sinyal</span>
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted">
            <span className="flex items-center gap-1.5 font-semibold text-foreground">
              <span className="h-2 w-2 rounded-full bg-success" />
              Di HP
            </span>
            <span className="flex flex-1 justify-center gap-1">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-neutral-dot" style={{ animationDelay: `${i * 0.2}s` }} />
              ))}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full border-[1.5px] border-neutral-dot" />
              Ke HRD
            </span>
          </div>
        </div>
        <p className="rounded-[14px] bg-warning-soft px-3 py-2.5 text-[12.5px] leading-[18px] text-warning">Jangan hapus aplikasi atau keluar akun sebelum terkirim, ya.</p>
        <button type="button" onClick={() => (setSim({ ...sim, net: 'ada' }), sync.mutate(undefined, { onSuccess: () => setResult(null) }))} className="mt-auto h-[46px] rounded-full bg-surface font-semibold">
          <IconRefresh size={15} /> Coba kirim sekarang
        </button>
      </PhoneScreen>
    );

  // ── Normal screen ───────────────────────────────────────────────────────────────────────
  const inProgress = phase === 'pulang' && w && now !== null ? Math.min(100, Math.max(0, ((now - w.start) / (w.end - w.start)) * 100)) : phase === 'selesai' ? 100 : 0;
  const breakStart = shift?.breakStart && w ? ((hm(shift.breakStart) - w.start) / (w.end - w.start)) * 100 : null;
  const breakWidth = shift && w ? (shift.breakMinutes / (w.end - w.start)) * 100 : 0;
  return (
    <PhoneScreen label="Absen">
      <header className="flex items-center gap-2.5">
        <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-surface text-sm font-semibold" style={{ background: e ? avatarColor(e.name) : undefined }}>
          {e ? initialsOf(e.name) : ''}
        </span>
        <span className="flex-1">
          <span className="block text-xs text-muted">{lookups.data ? `${dayName(weekday(lookups.data.today))}, ${fmtDate(lookups.data.today)}` : ''}</span>
          <span className="block text-base font-semibold">
            {greeting(now)}, {e?.name.split(' ')[0]}
          </span>
        </span>
        <Link href="/absensi/riwayat" className="rounded-full bg-surface/80 px-3 py-1.5 text-xs font-semibold">
          Riwayat
        </Link>
      </header>

      <div className="mt-3 text-center">
        <div className="tabular text-[56px] leading-none font-light tracking-tight" data-testid="clock">
          {now === null ? '--.--' : fmtHm(now)}
        </div>
        <p className="mt-2 text-sm text-muted" data-testid="headline">
          {headline}
        </p>
      </div>

      <div className="relative flex h-[230px] items-center justify-center">
        {phase === 'masuk' || phase === 'pulang' ? <span aria-hidden className={clsx('absolute h-[196px] w-[196px] animate-ping rounded-full opacity-30', phase === 'masuk' ? 'bg-accent' : 'bg-info')} style={{ animationDuration: '2.4s' }} /> : null}
        <button
          type="button"
          onClick={() => doTap()}
          disabled={phase === 'libur' || phase === 'selesai' || tap.isPending || !t}
          data-testid="tap-button"
          className={clsx('relative flex h-[196px] w-[196px] flex-col items-center justify-center rounded-full transition-transform active:scale-95', phase === 'masuk' && 'bg-[radial-gradient(circle_at_35%_30%,#D8F25A,#A3D30F_60%,#8CBF10)] text-[#0F141B] shadow-[0_18px_40px_rgb(125_178_19/0.4),inset_0_-6px_14px_rgb(125_178_19/0.33)]', phase === 'pulang' && 'bg-[radial-gradient(circle_at_35%_30%,#8DB1F5,#2F6FE4_65%)] text-white shadow-[0_18px_40px_rgb(47_111_228/0.35)]', (phase === 'selesai' || phase === 'libur') && 'bg-primary text-white shadow-[0_18px_40px_rgb(15_20_27/0.2)]')}
        >
          <span aria-hidden className="flex h-11 items-center">
            {phase === 'masuk' ? <IconFingerprint size={40} /> : phase === 'pulang' ? <IconHome size={40} /> : phase === 'libur' ? <IconLeaf size={40} /> : <IconCheck size={40} />}
          </span>
          <span className="mt-1.5 text-lg font-semibold">{tap.isPending ? 'Mengirim…' : phase === 'masuk' ? 'Masuk kerja' : phase === 'pulang' ? 'Pulang kerja' : phase === 'libur' ? 'Libur' : 'Sudah pulang'}</span>
          <span className={clsx('text-xs', phase === 'masuk' ? 'text-[#0F141B]/70' : 'text-white/70')}>{phase === 'masuk' || phase === 'pulang' ? 'Ketuk sekali' : phase === 'selesai' ? `${atHm(inEv?.at)} – ${atHm(outEv?.at)}` : 'tidak ada shift'}</span>
        </button>
      </div>

      <div className="flex flex-wrap justify-center gap-2 text-xs font-medium">
        <span className="flex h-[30px] items-center gap-1.5 rounded-full bg-surface px-3">
          <span aria-hidden className="h-[7px] w-[7px] rounded-full bg-success shadow-[0_0_0_3px_rgb(26_129_71/0.15)]" />
          Kamu di {branch?.name ?? 'toko'}
        </span>
        <span className="flex h-[30px] items-center gap-1.5 rounded-full bg-surface px-3">
          <IconCamera size={14} /> Foto wajah otomatis
        </span>
      </div>

      {shift ? (
        <section aria-label="Shift hari ini" className="flex flex-col gap-3 rounded-[22px] bg-surface p-4 shadow-[0_8px_24px_rgb(15_20_27/0.05)]">
          <div className="flex items-baseline justify-between">
            <span className="font-semibold">Shift {shift.name.toLowerCase()} hari ini</span>
            <span className="text-[13px] text-muted">
              {fmtHm(w!.start)} – {fmtHm(w!.end)}
            </span>
          </div>
          <div className="relative h-2.5 rounded-full bg-surface-2">
            <span className="absolute inset-y-0 left-0 rounded-full bg-accent-hover" style={{ width: `${inProgress}%` }} />
            {breakStart !== null ? <span className="absolute inset-y-0 rounded-sm bg-[repeating-linear-gradient(135deg,#F2B93B88_0_3px,#F2B93B33_3px_6px)]" style={{ left: `${breakStart}%`, width: `${breakWidth}%` }} /> : null}
            <span className="absolute -top-1 box-border h-[18px] w-[18px] -translate-x-1/2 rounded-full border-[3px] bg-surface" style={{ left: `${inProgress}%`, borderColor: phase === 'masuk' ? 'var(--color-neutral-dot)' : 'var(--accent-hover)' }} />
          </div>
          <div className="flex justify-between text-[11px] text-muted">
            <span>Masuk {fmtHm(w!.start)}</span>
            {shift.breakStart ? <span className="text-warning">Istirahat {shift.breakStart.replace(':', '.')}</span> : null}
            <span>Pulang {fmtHm(w!.end)}</span>
          </div>
          <div className="flex items-center gap-2.5 border-t border-surface-2 pt-2.5 text-[13px]">
            <span aria-hidden className="flex h-[30px] w-[30px] items-center justify-center rounded-full text-[11px] font-semibold" style={{ background: avatarColor(e?.supervisorName ?? '') }}>
              {initialsOf(e?.supervisorName ?? '?')}
            </span>
            <span className="flex-1 text-muted">
              Atasan hari ini: <b className="font-medium text-foreground">{e?.supervisorName ?? '—'}</b>
            </span>
          </div>
        </section>
      ) : null}

      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-[18px] bg-surface px-3.5 py-3">
          <p className="text-xs text-muted">Sisa cuti</p>
          <p className="mt-0.5">
            <span className="text-[22px] font-semibold">{e?.annualLeft ?? '—'}</span> <span className="text-[13px] text-muted">hari</span>
          </p>
        </div>
        <Link href="/absensi/riwayat" className="rounded-[18px] bg-surface px-3.5 py-3">
          <p className="text-xs text-muted">Bulan ini</p>
          <p className="mt-0.5">
            <span className="text-[22px] font-semibold">{present}×</span> <span className="text-[13px] text-muted">hadir, {lateCount}× telat</span>
          </p>
        </Link>
      </div>

      <details className="rounded-[18px] bg-ai-soft px-3.5 py-2.5 text-xs text-ai-ink" data-testid="simulator">
        <summary className="cursor-pointer font-semibold">Pratinjau: coba keadaan lain</summary>
        <div className="mt-2 flex flex-col gap-2">
          <SimRow
            label="Lokasi"
            value={sim.loc}
            onChange={(v) => setSim({ ...sim, loc: v as Sim['loc'] })}
            options={[
              ['toko', 'Di toko'],
              ['jauh', '340 m jauh'],
            ]}
          />
          <SimRow
            label="Wajah"
            value={sim.face}
            onChange={(v) => setSim({ ...sim, face: v as Sim['face'] })}
            options={[
              ['cocok', 'Cocok'],
              ['buram', 'Kurang jelas'],
            ]}
          />
          <SimRow
            label="Sinyal"
            value={sim.net}
            onChange={(v) => setSim({ ...sim, net: v as Sim['net'] })}
            options={[
              ['ada', 'Ada'],
              ['tidak', 'Tidak ada'],
            ]}
          />
          <button type="button" onClick={() => (reset.mutate(), setResult(null))} className="self-start rounded-full bg-surface px-3 py-1 font-semibold">
            Ulang absen hari ini
          </button>
        </div>
      </details>
    </PhoneScreen>
  );
}

function SimRow({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="flex items-center gap-2" role="radiogroup" aria-label={`Simulasi ${label.toLowerCase()}`}>
      <span className="w-12">{label}</span>
      {options.map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={clsx('rounded-full px-2.5 py-1', value === v ? 'bg-ai font-semibold text-white' : 'bg-surface')}>
          {l}
        </button>
      ))}
    </div>
  );
}

function TopBar({ name, clock, sub }: { name?: string; clock: number | null; sub: string }) {
  return (
    <header className="flex items-center gap-2.5">
      <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-surface text-sm font-semibold" style={{ background: name ? avatarColor(name) : undefined }}>
        {name ? initialsOf(name) : ''}
      </span>
      <span className="flex-1">
        <span className="block text-xs text-muted">{sub}</span>
        <span className="block text-base font-semibold">Absen</span>
      </span>
      <span className="tabular text-[22px] font-light">{clock === null ? '' : fmtHm(clock)}</span>
    </header>
  );
}

function greeting(now: number | null) {
  if (now === null) return 'Halo';
  const h = Math.floor(now / 60);
  return h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam';
}
