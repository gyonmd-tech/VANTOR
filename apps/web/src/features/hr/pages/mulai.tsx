'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useState } from 'react';
import { AiMark } from '@/components/brand';
import { useEmployees, useHrLookups, useScheduleDraft } from '../data';
import { PreviewBanner, Ring } from '../ui';

type Opt = { icon: string; name: string; desc: string; tag?: string; color: string; href?: string; action?: string };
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
        { icon: '⇪', name: 'Unggah Excel', desc: 'Pakai file yang sudah ada. Kolomnya kami cocokkan otomatis.', tag: 'paling cepat', color: '#7DB213', action: 'Unggah Excel tersambung ke Data Hub saat backend siap.' },
        { icon: '⇄', name: 'Ambil dari Pengguna', desc: 'Pengguna Vantor yang sudah ada jadi karyawan, tinggal dilengkapi.', color: '#4338CA', action: 'Mengambil dari Pengguna tersambung saat backend siap.' },
        { icon: '+', name: 'Tambah satu per satu', desc: 'Cocok kalau karyawannya belum banyak.', color: '#5B6270', href: '/hrd/karyawan/baru' },
      ],
    },
    {
      title: 'Tentukan lokasi absen',
      sub: L ? `${L.branches.length} cabang · radius ${L.branches.map((b) => b.radiusM).join('/')} m` : '',
      time: '± 3 menit',
      done: !!L && L.branches.every((b) => b.radiusM > 0 && b.methods.length > 0),
      status: L ? `${L.branches.length} cabang` : '',
      opts: [
        { icon: '📍', name: 'Atur lokasi & radius', desc: 'Titik dan radius tiap cabang untuk absen dari HP.', color: '#7DB213', href: '/hrd/pengaturan?bagian=aturan-absen' },
        { icon: '⌗', name: 'Sambungkan mesin absensi', desc: 'API ber-token atau impor file dari mesin.', color: '#5B6270', href: '/hrd/pengaturan?bagian=mesin' },
      ],
    },
    {
      title: 'Buat shift & jadwal',
      sub: L ? `${L.shifts.length} shift siap dipakai${draft.data?.publishedAt ? ' · jadwal sudah terbit' : ''}` : '',
      time: '± 5 menit',
      done: !!L && L.shifts.length > 0,
      status: draft.data?.changes.length ? `${draft.data.changes.length} perubahan belum terbit` : 'siap',
      opts: [
        { icon: '☀', name: 'Atur jam shift', desc: 'Pagi, siang, middle, kantor, gudang, malam.', color: '#2F6FE4', href: '/hrd/pengaturan?bagian=shift' },
        { icon: '▦', name: 'Susun jadwal minggu ini', desc: 'Seret, salin minggu lalu, lalu terbitkan.', color: '#A16207', href: '/hrd/jadwal' },
      ],
    },
    {
      title: 'Undang karyawan ke HP',
      sub: noAccount ? `${noAccount} karyawan belum punya akun` : 'Semua karyawan sudah diundang',
      time: '± 2 menit',
      done: noAccount === 0,
      status: noAccount ? `${noAccount} belum` : 'semua',
      opts: [
        { icon: '✆', name: 'Kirim lewat WhatsApp', desc: 'Satu pesan berisi tautan masuk, tanpa perlu kata sandi.', tag: `${noAccount} orang`, color: '#1A8147', action: `Undangan WhatsApp untuk ${noAccount} karyawan dikirim saat backend siap.` },
        { icon: '▩', name: 'Cetak kode QR', desc: 'Tempel di dekat mesin absen atau ruang istirahat.', color: '#0F141B', action: 'Kode QR undangan siap dicetak saat backend siap.' },
      ],
    },
  ];
  const done = steps.filter((s) => s.done).length;
  const current = open ?? steps.findIndex((s) => !s.done);
  return (
    <div className="flex flex-col gap-3.5 xl:flex-row">
      <div className="flex min-w-0 flex-1 flex-col gap-3.5">
        <div className="flex flex-wrap items-center gap-6 rounded-panel bg-[linear-gradient(120deg,#0F141B_0%,#2A2410_70%,#A16207_140%)] px-6 py-5 text-white">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[#C6EA1E]">PANDUAN MULAI HRD</p>
            <h1 className="mt-1 text-2xl leading-8 font-semibold">{done === steps.length ? 'HRD siap dipakai 🎉' : 'Tinggal beberapa langkah lagi'}</h1>
            <p className="mt-1 max-w-xl text-sm leading-5 text-white/75">Ikuti langkah di bawah — kira-kira 20 menit untuk perusahaan baru. Setelah itu karyawan bisa absen dan mengajukan cuti dari HP.</p>
          </div>
          <div className="text-center" data-testid="setup-progress">
            <Ring pct={(done / steps.length) * 100} size={88} color="#C6EA1E" label={`${done}/${steps.length}`} />
            <p className="text-xs text-white/70">langkah selesai</p>
          </div>
        </div>
        <PreviewBanner />
        {notice ? (
          <p role="status" className="rounded-card bg-ai-soft px-4 py-2.5 text-sm text-ai-ink">
            {notice}
          </p>
        ) : null}
        <ol className="flex flex-col gap-2">
          {steps.map((s, i) => {
            const isOpen = i === current && s.opts.length > 0;
            return (
              <li key={s.title} className={clsx('rounded-tile bg-surface px-4.5 py-3.5', isOpen && 'shadow-[0_0_0_2px_var(--color-primary),0_12px_28px_rgb(15_20_27/0.08)]')} data-testid="setup-step">
                <button type="button" onClick={() => setOpen(i)} aria-expanded={isOpen} className="flex w-full items-center gap-3.5 text-left">
                  <span className={clsx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-bold', s.done ? 'bg-accent' : isOpen ? 'bg-primary text-primary-foreground' : 'bg-surface-2 text-muted')}>{s.done ? '✓' : i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className={clsx('block font-semibold', isOpen ? 'text-base' : 'text-sm')}>{s.title}</span>
                    <span className="block text-[12.5px] text-muted">{s.sub}</span>
                  </span>
                  <span className={clsx('text-xs', s.done ? 'font-semibold text-success' : 'text-muted')}>{s.done ? `✓ ${s.status}` : s.status || s.time}</span>
                </button>
                {isOpen ? (
                  <div className="mt-3.5 grid gap-2.5" style={{ gridTemplateColumns: `repeat(${s.opts.length}, minmax(0, 1fr))` }}>
                    {s.opts.map((o, j) => {
                      const body = (
                        <>
                          <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl text-base font-bold text-white" style={{ background: o.color }}>
                            {o.icon}
                          </span>
                          <span className="mt-2.5 block font-semibold">{o.name}</span>
                          <span className="mt-0.5 block text-xs leading-[17px] text-muted">{o.desc}</span>
                          {o.tag ? <span className="absolute top-3 right-3 rounded-full bg-primary px-2 py-0.5 text-[10.5px] font-semibold text-primary-foreground">{o.tag}</span> : null}
                        </>
                      );
                      const cls = clsx('relative block rounded-card p-3.5 text-left', j === 0 ? 'bg-lime-tint shadow-[inset_0_0_0_1.5px_var(--accent-hover)]' : 'bg-background');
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
      <aside className="flex flex-col gap-3 xl:w-[320px] xl:shrink-0">
        <section className="flex flex-col gap-2 rounded-tile bg-surface p-4 text-[12.5px]">
          <p className="text-[13px] font-semibold">Sudah otomatis disiapkan</p>
          {[`${L?.leaveTypes.length ?? 11} jenis cuti sesuai UU Ketenagakerjaan`, 'Libur nasional & cuti bersama tahun ini', `${L?.branches.length ?? 4} cabang dari data perusahaan`, 'Peran Manajer HRD, Staf HRD, Atasan', 'Alur persetujuan: atasan → HR untuk cuti panjang'].map((t) => (
            <p key={t} className="flex gap-2">
              <span className="font-bold text-success">✓</span>
              {t}
            </p>
          ))}
        </section>
        <section className="flex flex-col gap-2 rounded-tile bg-[linear-gradient(160deg,#4338CA,#2A2190)] p-4 text-white">
          <p className="flex items-center gap-2 font-semibold">
            <AiMark size={22} />
            Butuh bantuan?
          </p>
          {['File Excel saya kolomnya beda, bisa?', 'Toko buka 2 shift, jadwalnya bagaimana?'].map((q) => (
            <Link key={q} href={`/assistant?q=${encodeURIComponent(q)}`} className="rounded-xl bg-white/12 px-2.5 py-2 text-[12.5px] hover:bg-white/20">
              “{q}”
            </Link>
          ))}
        </section>
      </aside>
    </div>
  );
}
