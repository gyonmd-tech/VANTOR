'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { AiMark } from '@/components/brand';
import { useEmployees, useHrLookups, useScheduleDraft } from '../data';
import { PreviewBanner, Ring } from '../ui';
import { IconArrowRight, IconCalendar, IconCheck, IconCheckCircle, IconChevronDown, IconClock, IconFingerprint, IconMapPin, IconPhone, IconPlus, IconQr, IconSparkles, IconSwap, IconTimer, IconUpload } from '@/components/icons';

type Opt = { icon: ReactNode; name: string; desc: string; tag?: string; color: string; href?: string; action?: string };
type StepDef = { title: string; sub: string; time: string; done: boolean; status: string; opts: Opt[] };

/**
 * Mulai HRD (kanvas "HRD › Perusahaan baru"): the setup checklist. Each step is ticked from the data
 * itself, so a company that already has people sees what is left (e.g. employees not invited yet).
 */
export function MulaiView() {
  const lookups = useHrLookups();
  const employees = useEmployees();
  const draft = useScheduleDraft();
  const [open, setOpen] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const emps = employees.data ?? [];
  const L = lookups.data;
  const noAccount = emps.filter((e) => !e.hasAccount).length;
  const steps: StepDef[] = [
    { title: 'Nyalakan modul HRD', sub: 'Modul HRD & Absensi sudah aktif', time: 'selesai', done: true, status: 'oleh Admin', opts: [] },
    {
      title: 'Masukkan data karyawan',
      sub: emps.length ? `${emps.length} karyawan sudah masuk` : 'Pilih cara yang paling gampang buat kamu',
      time: '± 10 menit',
      done: emps.length > 0,
      status: emps.length ? `${emps.length} orang` : '',
      opts: [
        { icon: <IconUpload size={18} />, name: 'Unggah Excel', desc: 'Pakai file yang sudah ada. Kolomnya kami cocokkan otomatis.', tag: 'paling cepat', color: '#7DB213', action: 'Unggah Excel tersambung ke Data Hub saat backend siap.' },
        { icon: <IconSwap size={18} />, name: 'Ambil dari Pengguna', desc: 'Pengguna Vantor yang sudah ada jadi karyawan, tinggal dilengkapi.', color: '#4338CA', action: 'Mengambil dari Pengguna tersambung saat backend siap.' },
        { icon: <IconPlus size={18} />, name: 'Tambah satu per satu', desc: 'Cocok kalau karyawannya belum banyak.', color: '#5B6270', href: '/hrd/karyawan/baru' },
      ],
    },
    {
      title: 'Tentukan lokasi absen',
      sub: L ? `${L.branches.length} cabang · radius ${L.branches.map((b) => b.radiusM).join('/')} m` : '',
      time: '± 3 menit',
      done: !!L && L.branches.every((b) => b.radiusM > 0 && b.methods.length > 0),
      status: L ? `${L.branches.length} cabang` : '',
      opts: [
        { icon: <IconMapPin size={18} />, name: 'Atur lokasi & radius', desc: 'Titik dan radius tiap cabang untuk absen dari HP.', color: '#7DB213', href: '/hrd/pengaturan?bagian=aturan-absen' },
        { icon: <IconFingerprint size={18} />, name: 'Sambungkan mesin absensi', desc: 'API ber-token atau impor file dari mesin.', color: '#5B6270', href: '/hrd/pengaturan?bagian=mesin' },
      ],
    },
    {
      title: 'Buat shift & jadwal',
      sub: L ? `${L.shifts.length} shift siap dipakai${draft.data?.publishedAt ? ' · jadwal sudah terbit' : ''}` : '',
      time: '± 5 menit',
      done: !!L && L.shifts.length > 0,
      status: draft.data?.changes.length ? `${draft.data.changes.length} perubahan belum terbit` : 'siap',
      opts: [
        { icon: <IconClock size={18} />, name: 'Atur jam shift', desc: 'Pagi, siang, middle, kantor, gudang, malam.', color: '#2F6FE4', href: '/hrd/pengaturan?bagian=shift' },
        { icon: <IconCalendar size={18} />, name: 'Susun jadwal minggu ini', desc: 'Salin minggu lalu atau isi per sel, lalu terbitkan.', color: '#A16207', href: '/hrd/jadwal' },
      ],
    },
    {
      title: 'Undang karyawan ke HP',
      sub: noAccount ? `${noAccount} karyawan belum punya akun` : 'Semua karyawan sudah diundang',
      time: '± 2 menit',
      done: noAccount === 0,
      status: noAccount ? `${noAccount} belum` : 'semua',
      opts: [
        { icon: <IconPhone size={18} />, name: 'Kirim lewat WhatsApp', desc: 'Satu pesan berisi tautan masuk, tanpa perlu kata sandi.', tag: `${noAccount} orang`, color: '#1A8147', action: `Undangan WhatsApp untuk ${noAccount} karyawan dikirim saat backend siap.` },
        { icon: <IconQr size={18} />, name: 'Cetak kode QR', desc: 'Tempel di dekat mesin absen atau ruang istirahat.', color: '#0F141B', action: 'Kode QR undangan siap dicetak saat backend siap.' },
      ],
    },
  ];
  const done = steps.filter((s) => s.done).length;
  const next = steps.findIndex((s) => !s.done);
  const current = open ?? next;
  const leftMin = steps.filter((s) => !s.done).reduce((a, s) => a + (Number(s.time.match(/\d+/)?.[0]) || 0), 0);
  return (
    <div className="flex flex-col gap-3 xl:flex-row xl:items-start">
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="relative overflow-hidden rounded-panel bg-[linear-gradient(120deg,#0F141B_0%,#1E2412_55%,#3C4A10_100%)] px-6 py-6 text-white">
          <span aria-hidden className="pointer-events-none absolute -top-16 -right-10 h-56 w-56 rounded-full bg-[#C6EA1E]/15 blur-2xl" />
          <span aria-hidden className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-48 rounded-full bg-[#4338CA]/25 blur-3xl" />
          <div className="relative flex flex-wrap items-center gap-6">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[#C6EA1E]">
                <IconSparkles size={13} />
                PANDUAN MULAI HRD
              </p>
              <h1 className="mt-1.5 text-[26px] leading-8 font-semibold">{done === steps.length ? 'HRD siap dipakai' : 'Tinggal beberapa langkah lagi'}</h1>
              <p className="mt-1.5 max-w-xl text-sm leading-5 text-white/75">Ikuti langkah di bawah — kira-kira 20 menit untuk perusahaan baru. Setelah itu karyawan bisa absen dan mengajukan cuti dari HP.</p>
              <div className="mt-4 flex flex-wrap gap-2 text-xs">
                <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5">
                  <IconCheckCircle size={13} className="text-[#C6EA1E]" />
                  {done} dari {steps.length} langkah selesai
                </span>
                {leftMin ? (
                  <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5">
                    <IconTimer size={13} />± {leftMin} menit lagi
                  </span>
                ) : null}
                {next >= 0 ? (
                  <button type="button" onClick={() => setOpen(next)} className="group flex items-center gap-1.5 rounded-full bg-[#C6EA1E] px-3 py-1.5 font-semibold text-[#0F141B] transition hover:-translate-y-px hover:shadow-card">
                    Lanjut: {steps[next]!.title}
                    <IconArrowRight size={13} className="transition group-hover:translate-x-0.5" />
                  </button>
                ) : null}
              </div>
            </div>
            <div className="flex flex-col items-center gap-1 rounded-2xl bg-white/[0.06] px-5 py-3 ring-1 ring-white/10" data-testid="setup-progress">
              <Ring pct={(done / steps.length) * 100} size={92} color="#C6EA1E" label={`${done}/${steps.length}`} />
              <p className="text-xs text-white/70">langkah selesai</p>
            </div>
          </div>
          <div className="relative mt-5 flex gap-1" aria-hidden>
            {steps.map((s, i) => (
              <span key={s.title} className={clsx('h-1.5 flex-1 rounded-full transition-colors', s.done ? 'bg-[#C6EA1E]' : i === current ? 'bg-white/50' : 'bg-white/15')} />
            ))}
          </div>
        </div>
        <PreviewBanner />
        {notice ? (
          <p role="status" className="flex items-center gap-2 rounded-card bg-ai-soft px-4 py-2.5 text-sm text-ai-ink">
            <IconCheckCircle size={15} />
            {notice}
          </p>
        ) : null}
        <ol className="relative flex flex-col gap-2.5">
          <span aria-hidden className="absolute top-6 bottom-6 left-[35px] w-0.5 rounded-full bg-surface-2" />
          {steps.map((s, i) => {
            const isOpen = i === current && s.opts.length > 0;
            return (
              <li key={s.title} className={clsx('relative rounded-tile bg-surface px-4.5 py-3.5 transition', isOpen ? 'shadow-[0_0_0_2px_var(--color-primary),0_12px_28px_rgb(15_20_27/0.08)]' : 'shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.04)] hover:shadow-[0_8px_20px_rgb(15_20_27/0.08)]')} data-testid="setup-step">
                <button type="button" onClick={() => setOpen(isOpen ? -1 : i)} aria-expanded={isOpen} className="flex w-full items-center gap-3.5 text-left">
                  <span className={clsx('relative z-[1] flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-bold ring-4 ring-surface transition', s.done ? 'bg-accent text-accent-foreground' : isOpen ? 'bg-primary text-primary-foreground' : 'bg-surface-2 text-muted')}>{s.done ? <IconCheck size={16} /> : i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className={clsx('flex items-center gap-2 font-semibold', isOpen ? 'text-base' : 'text-sm', s.done && !isOpen && 'text-muted')}>
                      {s.title}
                      {i === next ? <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10.5px] font-semibold text-warning">berikutnya</span> : null}
                    </span>
                    <span className="block text-[12.5px] text-muted">{s.sub}</span>
                  </span>
                  <span className={clsx('flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs', s.done ? 'bg-success-soft font-semibold text-success' : 'bg-background text-muted')}>
                    {s.done ? <IconCheck size={13} /> : <IconClock size={12} />}
                    {s.done ? s.status : s.status || s.time}
                  </span>
                  {s.opts.length ? <IconChevronDown size={16} className={clsx('shrink-0 text-muted transition', isOpen && 'rotate-180')} /> : <span className="w-4" />}
                </button>
                {isOpen ? (
                  <div className="mt-3.5 grid animate-[fadeIn_200ms_ease-out] gap-2.5 pl-[50px] md:grid-cols-[repeat(var(--n),minmax(0,1fr))]" style={{ ['--n' as string]: s.opts.length }}>
                    {s.opts.map((o, j) => {
                      const body = (
                        <>
                          <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-[inset_0_-2px_0_rgb(0_0_0/0.12)] transition group-hover:scale-105" style={{ background: o.color }}>
                            {o.icon}
                          </span>
                          <span className="mt-2.5 block font-semibold">{o.name}</span>
                          <span className="mt-0.5 block text-xs leading-[17px] text-muted">{o.desc}</span>
                          <span className="mt-2.5 flex items-center gap-1 text-xs font-semibold">
                            {o.href ? 'Buka' : 'Mulai'}
                            <IconArrowRight size={13} className="transition group-hover:translate-x-0.5" />
                          </span>
                          {o.tag ? <span className="absolute top-3 right-3 rounded-full bg-primary px-2 py-0.5 text-[10.5px] font-semibold text-primary-foreground">{o.tag}</span> : null}
                        </>
                      );
                      const cls = clsx('group relative block rounded-card p-3.5 text-left transition hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgb(15_20_27/0.1)]', j === 0 ? 'bg-lime-tint shadow-[inset_0_0_0_1.5px_var(--color-accent-hover)]' : 'bg-background hover:bg-surface hover:ring-1 hover:ring-border');
                      return o.href ? (
                        <Link key={o.name} href={o.href} className={cls}>
                          {body}
                        </Link>
                      ) : (
                        <button key={o.name} type="button" onClick={() => setNotice(o.action ?? null)} className={cls}>
                          {body}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
      <aside className="flex flex-col gap-3 xl:sticky xl:top-3 xl:w-[330px] xl:shrink-0">
        <section className="flex flex-col gap-2.5 rounded-tile bg-surface p-4 text-[12.5px] shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.05)]">
          <p className="flex items-center gap-2 text-[13px] font-semibold">
            <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-lg bg-lime-tint">
              <IconSparkles size={14} />
            </span>
            Sudah otomatis disiapkan
          </p>
          {[`${L?.leaveTypes.length ?? 11} jenis cuti sesuai UU Ketenagakerjaan`, 'Libur nasional & cuti bersama tahun ini', `${L?.branches.length ?? 4} cabang dari data perusahaan`, 'Peran Manajer HRD, Staf HRD, Atasan', 'Alur persetujuan: atasan → HR untuk cuti panjang'].map((t) => (
            <p key={t} className="flex gap-2 rounded-lg px-1.5 py-1 transition hover:bg-background">
              <IconCheck size={15} className="mt-px shrink-0 text-success" />
              {t}
            </p>
          ))}
          <Link href="/hrd/pengaturan" className="group mt-1 flex items-center justify-center gap-1 rounded-full bg-background py-2 text-xs font-semibold transition hover:bg-surface-2">
            Lihat semua pengaturan <IconArrowRight size={13} className="transition group-hover:translate-x-0.5" />
          </Link>
        </section>
        <section className="relative flex flex-col gap-2 overflow-hidden rounded-tile bg-[linear-gradient(160deg,#4338CA,#2A2190)] p-4 text-white">
          <span aria-hidden className="pointer-events-none absolute -top-10 -right-8 h-32 w-32 rounded-full bg-white/10 blur-xl" />
          <p className="relative flex items-center gap-2 font-semibold">
            <AiMark size={22} />
            Butuh bantuan?
          </p>
          <p className="relative text-xs text-white/75">Tanyakan ke Asisten AI — jawabannya mengikuti data perusahaanmu.</p>
          {['File Excel saya kolomnya beda, bisa?', 'Toko buka 2 shift, jadwalnya bagaimana?'].map((q) => (
            <Link key={q} href={`/assistant?q=${encodeURIComponent(q)}`} className="group relative flex items-center gap-2 rounded-xl bg-white/12 px-3 py-2 text-[12.5px] transition hover:bg-white/20">
              <span className="flex-1">“{q}”</span>
              <IconArrowRight size={13} className="shrink-0 opacity-60 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
            </Link>
          ))}
        </section>
      </aside>
    </div>
  );
}
