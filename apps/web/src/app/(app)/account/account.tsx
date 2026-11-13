'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  IDENTITY_COLORS,
  MOTIFS,
  NOTIFY_KEYS,
  WORK_STATUSES,
  changeOwnPasswordSchema,
  type ChangeOwnPasswordInput,
  type IdentityColor,
  type Motif,
  type MyProfileDto,
  type NotifyKey,
  type WorkStatus,
} from '@vantor/contracts';
import Link from 'next/link';
import { useId, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DateInput } from '@/components/date-picker';
import { Modal, Notice, Tabs } from '@/components/kit';
import { MOTIF_ICON, UserAvatar, UserBanner } from '@/components/identity';
import { useApprovals } from '@/features/admin/api';
import { profileKeys, useMyActivity, useMyProfile } from '@/features/profile/api';
import { api, ApiError } from '@/lib/api';
import { applyApiError } from '@/lib/form-errors';
import { cropToDataUrl } from '@/lib/image';
import { formatDateTime, timeAgo } from '@/lib/format';

type Tab = 'summary' | 'activity' | 'access' | 'security' | 'prefs';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const sinceLabel = (iso: string | null) => (iso ? `Bergabung ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : null);
const STATUS_TONE: Record<WorkStatus, string> = { ON_DUTY: 'bg-success-soft text-success', BREAK: 'bg-warning-soft text-warning', LEAVE: 'bg-surface-2 text-muted' };
const DOT: Record<WorkStatus, string> = { ON_DUTY: 'bg-success-dot', BREAK: 'bg-warning-dot', LEAVE: 'bg-neutral-dot' };

/** Own profile (design 08/09): identity banner + photo, month stats, work, access, security, preferences. */
export function Account() {
  const { data: p, isLoading, error } = useMyProfile();
  const [tab, setTab] = useState<Tab>('summary');
  const [editing, setEditing] = useState<'look' | 'profile' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  if (isLoading) return <p className="text-sm text-muted">Memuat profil…</p>;
  if (error || !p) return <Alert>{error?.message ?? 'Profil tidak bisa dimuat'}</Alert>;
  const c = p.card;
  const diff = p.stats.docsThisMonth - p.stats.docsLastMonth;
  return (
    <>
      <header className="flex flex-wrap items-center gap-3 px-1">
        <h1 className="flex-1 text-[28px] font-normal tracking-tight">Profil saya</h1>
      </header>
      {message ? <Notice>{message}</Notice> : null}

      <section aria-label="Kartu profil" className="overflow-hidden rounded-panel bg-surface">
        <div className="relative">
          <UserBanner motif={c.motif} color={c.color} photoUrl={c.bannerUrl} className="h-[148px] sm:h-[220px]" />
          <button type="button" onClick={() => setEditing('look')} className="absolute top-3 right-3 inline-flex h-10 items-center gap-2 rounded-full bg-white/90 px-4 text-[13px] font-medium text-[#0F141B] hover:bg-white">
            Ubah tampilan
          </button>
        </div>
        <div className="flex flex-wrap items-end gap-5 px-5 pb-5 sm:px-7">
          <div className="relative -mt-11 sm:-mt-14">
            <UserAvatar name={c.fullName} color={c.color} photoUrl={c.photoUrl} size={112} ring status={c.workStatus} className="max-sm:!h-[88px] max-sm:!w-[88px]" />
          </div>
          <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-1.5 pt-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-[26px] font-medium tracking-tight">{c.fullName}</h2>
              <span className={`inline-flex h-[26px] items-center gap-1.5 rounded-full px-2.5 text-xs font-medium ${STATUS_TONE[c.workStatus]}`}>
                <span className={`h-[7px] w-[7px] rounded-full ${DOT[c.workStatus]}`} />
                {WORK_STATUSES[c.workStatus]}
                {c.statusUntil ? ` · sampai ${c.statusUntil}` : ''}
              </span>
            </div>
            <p className="text-[15px] text-foreground/80">
              {p.roles.map((r) => r.name).join(', ')} · {p.branches.map((b) => b.code).join(', ')}
            </p>
            <p className="flex flex-wrap gap-4 text-[13px] text-muted">
              <span className="font-mono">{c.username}</span>
              {p.phone ? <span>{p.phone}</span> : null}
              {sinceLabel(p.joinedAt) ? <span>{sinceLabel(p.joinedAt)}</span> : null}
            </p>
          </div>
          <Button onClick={() => setEditing('profile')}>Edit profil</Button>
        </div>
        {p.motto || p.skills.length ? (
          <div className="mx-5 flex flex-wrap items-center gap-2.5 border-t border-border pt-3.5 pb-5 sm:mx-7">
            {p.motto ? <p className="flex-[1_1_320px] text-[15px] text-foreground/80 italic">“{p.motto}”</p> : null}
            {p.skills.map((s) => (
              <span key={s} className="inline-flex h-[30px] items-center rounded-full bg-surface-2 px-3 text-[13px]">
                {s}
              </span>
            ))}
          </div>
        ) : null}
      </section>

      <section aria-label="Bulan ini" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Dokumen diproses · bulan ini" value={String(p.stats.docsThisMonth)} hint={diff === 0 ? 'sama dg bln lalu' : `${diff > 0 ? '+' : ''}${diff} vs bln lalu`} />
        <Stat label="Approval diputuskan" value={String(p.stats.approvalsDecided)} hint={p.stats.approvalAvgHours !== null ? `rata-rata ${String(p.stats.approvalAvgHours).replace('.', ',')} jam` : '—'} accent />
        <Stat label="Hari aktif · bulan ini" value={String(p.stats.activeDays)} hint="hari ada aktivitas" />
        <Stat label="Masuk terakhir" value={p.stats.lastLoginAt ? timeAgo(p.stats.lastLoginAt) : '—'} hint={`${p.sessions.length} perangkat aktif`} small />
      </section>

      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'summary', label: 'Ringkasan' },
          { key: 'activity', label: 'Aktivitas' },
          { key: 'access', label: 'Akses & cabang' },
          { key: 'security', label: 'Keamanan' },
          { key: 'prefs', label: 'Preferensi' },
        ]}
      />
      {tab === 'summary' ? (
        <div className="flex flex-wrap items-start gap-4">
          <div className="flex min-w-0 flex-[3_1_420px] flex-col gap-4">
            <WaitingForMe />
            <Activity take={5} />
          </div>
          <div className="flex min-w-0 flex-[2_1_300px] flex-col gap-4">
            <Access p={p} />
            <Notifications p={p} />
          </div>
        </div>
      ) : tab === 'activity' ? (
        <Activity take={15} />
      ) : tab === 'access' ? (
        <Access p={p} full />
      ) : tab === 'security' ? (
        <Security p={p} />
      ) : (
        <Notifications p={p} />
      )}

      <Modal open={editing === 'look'} onClose={() => setEditing(null)} title="Ubah tampilan" wide>
        {editing === 'look' ? <LookEditor p={p} onDone={(m) => { setEditing(null); setMessage(m); }} /> : null}
      </Modal>
      <Modal open={editing === 'profile'} onClose={() => setEditing(null)} title="Edit profil">
        {editing === 'profile' ? <ProfileEditor p={p} onDone={(m) => { setEditing(null); setMessage(m); }} /> : null}
      </Modal>
    </>
  );
}

function Stat({ label, value, hint, accent, small }: { label: string; value: string; hint: string; accent?: boolean; small?: boolean }) {
  return (
    <div className={`flex flex-col gap-4 rounded-tile p-4 ${accent ? 'bg-accent text-accent-foreground' : 'bg-surface'}`}>
      <p className={`text-[13px] ${accent ? '' : 'text-muted'}`}>{label}</p>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className={`tabular font-light ${small ? 'text-[22px]' : 'text-[34px] leading-none'}`}>{value}</span>
        <span className={`text-xs ${accent ? '' : 'text-muted'}`}>{hint}</span>
      </div>
    </div>
  );
}

function WaitingForMe() {
  const { data } = useApprovals({ box: 'mine', status: 'PENDING', page: 1, pageSize: 5 });
  const rows = (data?.data ?? []).filter((r) => r.canDecide);
  return (
    <section className="flex flex-col gap-2.5 rounded-panel bg-surface p-5">
      <div className="flex items-center justify-between">
        <h3 className="text-[17px] font-medium">Menunggu saya</h3>
        <Link href="/approvals" className="text-[13px] hover:underline">Approval ›</Link>
      </div>
      {rows.length === 0 ? <p className="text-sm text-muted">Tidak ada yang menunggu keputusan Anda.</p> : null}
      {rows.map((r) => (
        <Link key={r.id} href="/approvals" className="flex items-center gap-3 rounded-card bg-surface-2 p-3 hover:brightness-[0.98]">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">{r.docTypeLabel} · {r.docNo}</span>
            <span className="block text-xs text-muted">dari {r.requester.fullName} · {timeAgo(r.createdAt)}</span>
          </span>
          <span className="text-[13px] font-medium">Tinjau</span>
        </Link>
      ))}
    </section>
  );
}

function Activity({ take }: { take: number }) {
  const { data, isLoading } = useMyActivity();
  return (
    <section className="flex flex-col gap-1 rounded-panel bg-surface p-5">
      <h3 className="mb-2 text-[17px] font-medium">Aktivitas terbaru</h3>
      {isLoading ? <p className="text-sm text-muted">Memuat…</p> : null}
      {data && data.length === 0 ? <p className="text-sm text-muted">Belum ada aktivitas.</p> : null}
      <ol className="flex flex-col">
        {(data ?? []).slice(0, take).map((a, i, arr) => (
          <li key={a.id} className="flex gap-3.5 py-2.5">
            <span className="flex w-2.5 flex-col items-center">
              <span className={`mt-1.5 h-2.5 w-2.5 rounded-full ${i === 0 ? 'bg-primary' : 'bg-neutral-dot'}`} />
              {i < arr.length - 1 ? <span className="mt-1 w-px flex-1 bg-border" /> : null}
            </span>
            <span className="flex-1">
              <span className="block text-sm">
                {a.label} {a.docNo ? <span className="font-mono text-xs">{a.docNo}</span> : null}
              </span>
              <span className="block text-xs text-muted">{formatDateTime(a.at)}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Access({ p, full }: { p: MyProfileDto; full?: boolean }) {
  return (
    <section className="flex flex-col gap-3 rounded-panel bg-surface p-5">
      <h3 className="text-[17px] font-medium">Akses & cabang</h3>
      <div className="flex flex-wrap gap-2">
        {p.roles.map((r) => (
          <span key={r.code} className="inline-flex h-[30px] items-center rounded-full bg-primary px-3 text-[13px] text-primary-foreground">{r.name}</span>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {p.branches.map((b) => (
          <span key={b.id} title={b.name} className="inline-flex h-[30px] items-center rounded-full bg-surface-2 px-3 font-mono text-xs">{b.code}</span>
        ))}
      </div>
      <p className="text-[13px] leading-relaxed text-muted">
        {p.permissionCount} izin. Peran & cabang diatur Admin IT{full ? ' — minta perubahan lewat admin bila tugas Anda berubah.' : '.'}
      </p>
    </section>
  );
}

function Notifications({ p }: { p: MyProfileDto }) {
  const qc = useQueryClient();
  const [err, setErr] = useState<string | null>(null);
  const toggle = async (k: NotifyKey) => {
    setErr(null);
    try {
      const next = await api<MyProfileDto>('/me/notifications', { method: 'PUT', body: { ...p.notify, [k]: !p.notify[k] } });
      qc.setQueryData(profileKeys.me, next);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Gagal menyimpan');
    }
  };
  return (
    <section className="flex flex-col gap-1 rounded-panel bg-surface p-5">
      <h3 className="mb-1.5 text-[17px] font-medium">Notifikasi</h3>
      {err ? <Alert>{err}</Alert> : null}
      {(Object.keys(NOTIFY_KEYS) as NotifyKey[]).map((k, i, arr) => (
        <div key={k} className={`flex items-center justify-between gap-3 py-2.5 ${i < arr.length - 1 ? 'border-b border-border' : ''}`}>
          <span className="text-sm">{NOTIFY_KEYS[k]}</span>
          <button type="button" role="switch" aria-checked={p.notify[k]} aria-label={NOTIFY_KEYS[k]} onClick={() => void toggle(k)} className={`inline-flex h-[26px] w-11 shrink-0 rounded-full p-[3px] ${p.notify[k] ? 'justify-end bg-primary' : 'justify-start bg-[#C9CED9]'}`}>
            <span className={`h-5 w-5 rounded-full ${p.notify[k] ? 'bg-accent' : 'bg-white'}`} />
          </button>
        </div>
      ))}
    </section>
  );
}

function Security({ p }: { p: MyProfileDto }) {
  const uid = useId();
  const qc = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const form = useForm<ChangeOwnPasswordInput>({ resolver: zodResolver(changeOwnPasswordSchema) });
  const e = form.formState.errors;
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    setDone(null);
    try {
      const r = await api<{ revokedSessions: number }>('/auth/change-password', { method: 'POST', body: v });
      form.reset({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setDone(r.revokedSessions > 0 ? `Password diganti. ${r.revokedSessions} sesi di perangkat lain telah dikeluarkan.` : 'Password diganti.');
      void qc.invalidateQueries({ queryKey: profileKeys.me });
    } catch (err) {
      applyApiError(err, form.setError, setFormError);
    }
  });
  const revoke = async (id: string) => {
    await api(`/me/sessions/${id}`, { method: 'DELETE' });
    void qc.invalidateQueries({ queryKey: profileKeys.me });
  };
  return (
    <div className="flex flex-wrap items-start gap-4">
      <section className="flex min-w-0 flex-[1_1_360px] flex-col gap-3 rounded-panel bg-surface p-5">
        <h3 className="text-[17px] font-medium">Perangkat aktif</h3>
        {p.sessions.map((s) => (
          <div key={s.id} className="flex items-center justify-between gap-3 border-b border-border py-2 last:border-0">
            <span className="min-w-0">
              <span className="block truncate text-sm">{s.userAgent ? s.userAgent.replace(/\(.*?\)/g, '').slice(0, 60) : 'Perangkat tidak dikenal'}</span>
              <span className="block text-xs text-muted">{s.ip ?? '—'} · masuk {formatDateTime(s.createdAt)}{s.current ? ' · perangkat ini' : ''}</span>
            </span>
            {s.current ? null : (
              <Button variant="ghost" size="sm" onClick={() => void revoke(s.id)}>
                Keluarkan
              </Button>
            )}
          </div>
        ))}
      </section>
      <section className="min-w-0 flex-[1_1_360px] rounded-panel bg-surface p-5">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <h3 className="text-[17px] font-medium">Ganti password</h3>
          {formError ? <Alert>{formError}</Alert> : null}
          {done ? <Notice>{done}</Notice> : null}
          <Field label="Password saat ini" htmlFor={`${uid}-cur`} error={e.currentPassword?.message}>
            <Input id={`${uid}-cur`} type="password" autoComplete="current-password" {...form.register('currentPassword')} />
          </Field>
          <Field label="Password baru" htmlFor={`${uid}-new`} error={e.newPassword?.message} hint="Minimal 10 karakter, berisi huruf dan angka">
            <Input id={`${uid}-new`} type="password" autoComplete="new-password" {...form.register('newPassword')} />
          </Field>
          <Field label="Ulangi password baru" htmlFor={`${uid}-confirm`} error={e.confirmPassword?.message}>
            <Input id={`${uid}-confirm`} type="password" autoComplete="new-password" {...form.register('confirmPassword')} />
          </Field>
          <Button type="submit" disabled={form.formState.isSubmitting}>
            Ganti password
          </Button>
        </form>
      </section>
      {p.pin.allowed ? <PinForm p={p} /> : null}
    </div>
  );
}

/** M7: the store head's approval PIN at the register; M7b: also every cashier's offline sign-in PIN. */
function PinForm({ p }: { p: MyProfileDto }) {
  const uid = useId();
  const qc = useQueryClient();
  const [f, setF] = useState({ currentPassword: '', pin: '', pinConfirm: '' });
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  return (
    <section className="min-w-0 flex-[1_1_360px] rounded-panel bg-surface p-5">
      <form
        className="space-y-4"
        noValidate
        onSubmit={async (ev) => {
          ev.preventDefault();
          setErr(null);
          setDone(null);
          try {
            const next = await api<MyProfileDto>('/me/pin', { method: 'PUT', body: f });
            qc.setQueryData(profileKeys.me, next);
            setF({ currentPassword: '', pin: '', pinConfirm: '' });
            setDone('PIN kasir disimpan.');
          } catch (x) {
            setErr(x instanceof ApiError ? (x.problem.errors?.[0]?.message ?? x.message) : 'Gagal menyimpan');
          }
        }}
      >
        <h3 className="text-[17px] font-medium">PIN kasir</h3>
        <p className="text-[13px] text-muted">
          {p.pin.set ? `PIN aktif sejak ${formatDateTime(p.pin.setAt)}. Isi lagi untuk mengganti.` : 'Belum ada PIN.'} PIN dipakai untuk masuk kasir saat internet putus dan, bagi Kepala Toko, untuk menyetujui diskon besar, bon melewati limit, retur, dan ambil uang laci. Mengganti PIN membuat persetujuan offline lama perlu dicek.
        </p>
        {err ? <Alert>{err}</Alert> : null}
        {done ? <Notice>{done}</Notice> : null}
        <Field label="Password saat ini" htmlFor={`${uid}-pw`}>
          <Input id={`${uid}-pw`} type="password" autoComplete="current-password" value={f.currentPassword} onChange={(x) => setF({ ...f, currentPassword: x.target.value })} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="PIN baru (6 angka)" htmlFor={`${uid}-pin`}>
            <Input id={`${uid}-pin`} type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={f.pin} onChange={(x) => setF({ ...f, pin: x.target.value.replace(/\D/g, '') })} />
          </Field>
          <Field label="Ulangi PIN" htmlFor={`${uid}-pin2`}>
            <Input id={`${uid}-pin2`} type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={f.pinConfirm} onChange={(x) => setF({ ...f, pinConfirm: x.target.value.replace(/\D/g, '') })} />
          </Field>
        </div>
        <Button type="submit" disabled={f.pin.length !== 6 || !f.currentPassword}>
          {p.pin.set ? 'Ganti PIN' : 'Simpan PIN'}
        </Button>
      </form>
    </section>
  );
}

function LookEditor({ p, onDone }: { p: MyProfileDto; onDone: (m: string) => void }) {
  const qc = useQueryClient();
  const [motif, setMotif] = useState<Motif>(p.card.motif);
  const [color, setColor] = useState<IdentityColor>(p.card.color);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const photoRef = useRef<HTMLInputElement>(null);
  const bannerRef = useRef<HTMLInputElement>(null);
  const motifs = Object.keys(MOTIFS) as Motif[];
  const colors = Object.keys(IDENTITY_COLORS) as IdentityColor[];
  const set = (next: MyProfileDto) => qc.setQueryData(profileKeys.me, next);
  const upload = async (kind: 'photo' | 'banner', file: File | undefined) => {
    if (!file) return;
    setErr(null);
    setBusy(true);
    try {
      const dataUrl = kind === 'photo' ? await cropToDataUrl(file, 400, 400) : await cropToDataUrl(file, 1600, 400, 0.8);
      set(await api<MyProfileDto>(`/me/${kind}`, { method: 'POST', body: { dataUrl } }));
      void qc.invalidateQueries({ queryKey: ['profile', 'cards'] });
    } catch (e) {
      setErr(e instanceof ApiError || e instanceof Error ? e.message : 'Gagal mengunggah');
    } finally {
      setBusy(false);
    }
  };
  const remove = async (kind: 'photo' | 'banner') => {
    set(await api<MyProfileDto>(`/me/${kind}`, { method: 'DELETE' }));
    void qc.invalidateQueries({ queryKey: ['profile', 'cards'] });
  };
  const c = p.card;
  return (
    <div className="space-y-5">
      {err ? <Alert>{err}</Alert> : null}
      <div className="overflow-hidden rounded-tile bg-surface-2">
        <UserBanner motif={motif} color={color} photoUrl={c.bannerUrl} className="h-[110px]" />
        <div className="flex items-end gap-3 px-4 pb-4">
          <UserAvatar name={c.fullName} color={color} photoUrl={c.photoUrl} size={72} ring className="-mt-9" />
          <span className="pb-1 text-sm font-medium">{c.fullName}</span>
          <span className="ml-auto pb-1 text-xs text-muted">pratinjau</span>
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-[13px] text-muted">Foto profil</p>
        <div className="flex flex-wrap gap-2">
          <input ref={photoRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Pilih foto profil" onChange={(e) => void upload('photo', e.target.files?.[0])} />
          <Button variant="secondary" disabled={busy} onClick={() => photoRef.current?.click()}>{c.photoUrl ? 'Ganti foto' : 'Unggah foto'}</Button>
          {c.photoUrl ? <Button variant="ghost" disabled={busy} onClick={() => void remove('photo')}>Pakai inisial</Button> : null}
        </div>
        <p className="text-xs text-muted">Dipotong persegi di tengah, disimpan 400×400.</p>
      </div>

      <div className="space-y-2">
        <p className="text-[13px] text-muted">Motif</p>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {motifs.map((m) => (
            <button key={m} type="button" aria-pressed={motif === m} onClick={() => setMotif(m)} className={`flex h-14 flex-col items-center justify-center gap-0.5 rounded-card text-xs ${motif === m ? 'bg-primary text-accent' : 'bg-surface-2 hover:brightness-[0.98]'}`}>
              <svg width="28" height="16" viewBox="0 0 28 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={MOTIF_ICON[m]} /></svg>
              {MOTIFS[m]}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-[13px] text-muted">Warna</p>
        <div className="flex flex-wrap gap-3">
          {colors.map((k) => (
            <button key={k} type="button" aria-label={IDENTITY_COLORS[k].label} aria-pressed={color === k} title={IDENTITY_COLORS[k].label} onClick={() => setColor(k)} className="h-10 w-10 rounded-full" style={{ background: IDENTITY_COLORS[k].base, boxShadow: color === k ? '0 0 0 3px var(--surface), 0 0 0 5px #0F141B' : 'inset 0 0 0 1px rgba(0,0,0,0.08)' }} />
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input ref={bannerRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Pilih foto banner" onChange={(e) => void upload('banner', e.target.files?.[0])} />
        <Button variant="ghost" disabled={busy} onClick={() => bannerRef.current?.click()}>{c.bannerUrl ? 'Ganti foto banner' : 'Unggah foto banner (4:1)'}</Button>
        {c.bannerUrl ? <Button variant="ghost" disabled={busy} onClick={() => void remove('banner')}>Kembali ke motif</Button> : null}
      </div>

      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => { setMotif(motifs[Math.floor(Math.random() * motifs.length)]!); setColor(colors[Math.floor(Math.random() * colors.length)]!); }}>Acak</Button>
        <Button
          className="flex-1"
          disabled={busy}
          onClick={async () => {
            setErr(null);
            try {
              set(await api<MyProfileDto>('/me/appearance', { method: 'PUT', body: { motif, color } }));
              void qc.invalidateQueries({ queryKey: ['profile', 'cards'] });
              onDone('Tampilan profil disimpan.');
            } catch (e) {
              setErr(e instanceof ApiError ? e.message : 'Gagal menyimpan');
            }
          }}
        >
          Simpan tampilan
        </Button>
      </div>
    </div>
  );
}

function ProfileEditor({ p, onDone }: { p: MyProfileDto; onDone: (m: string) => void }) {
  const uid = useId();
  const qc = useQueryClient();
  const [motto, setMotto] = useState(p.motto ?? '');
  const [phone, setPhone] = useState(p.phone ?? '');
  const [skills, setSkills] = useState(p.skills.join(', '));
  const [workStatus, setStatus] = useState<WorkStatus>(p.card.workStatus);
  const [until, setUntil] = useState(p.card.statusUntil ?? '');
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      {err ? <Alert>{err}</Alert> : null}
      <Field label="Motto / tentang saya" htmlFor={`${uid}-m`} hint="Maks. 160 karakter, tampil di profil Anda">
        <Input id={`${uid}-m`} maxLength={160} value={motto} onChange={(e) => setMotto(e.target.value)} />
      </Field>
      <Field label="Keahlian" htmlFor={`${uid}-s`} hint="Pisahkan dengan koma, maks. 8">
        <Input id={`${uid}-s`} value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="mis. Opname, Forklift SIO" />
      </Field>
      <Field label="Telepon kerja" htmlFor={`${uid}-p`}>
        <Input id={`${uid}-p`} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Status" htmlFor={`${uid}-st`}>
          <Dropdown id={`${uid}-st`} value={workStatus} onChange={(v) => setStatus(v as WorkStatus)} options={Object.entries(WORK_STATUSES).map(([value, label]) => ({ value, label }))} />
        </Field>
        {workStatus === 'LEAVE' ? (
          <Field label="Kembali tanggal" htmlFor={`${uid}-u`}>
            <DateInput id={`${uid}-u`} value={until} onChange={setUntil} clearable />
          </Field>
        ) : null}
      </div>
      <Button
        onClick={async () => {
          setErr(null);
          try {
            const next = await api<MyProfileDto>('/me/profile', {
              method: 'PUT',
              body: { motto, phone, skills: skills.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 8), workStatus, statusUntil: workStatus === 'LEAVE' ? until : '' },
            });
            qc.setQueryData(profileKeys.me, next);
            void qc.invalidateQueries({ queryKey: ['profile', 'cards'] });
            onDone('Profil disimpan.');
          } catch (e) {
            setErr(e instanceof ApiError ? e.message : 'Gagal menyimpan');
          }
        }}
      >
        Simpan profil
      </Button>
    </div>
  );
}
