'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useState } from 'react';
import { addDays, EMPLOYMENT_TYPES } from '@vantor/contracts';
import { Ring } from '../../ui';
import { useHrLookups, useMyDays, useMyEmployee, useMyNotifications, useMyRequests, useSubmitDataChange, type EmployeeRow } from '../../data';
import { avatarColor, fmtDate, initialsOf, tenureLabel } from '../../format';
import { PhoneScreen } from './shell';

type Field = { key: string; label: string; value: (e: EmployeeRow) => string; editable: boolean; hint?: string };
const FIELDS: Field[] = [
  { key: 'Nomor HP', label: 'Nomor HP', value: (e) => e.phone, editable: true },
  { key: 'Email', label: 'Email', value: (e) => e.email ?? '—', editable: true },
  { key: 'Alamat', label: 'Alamat', value: (e) => e.sensitive.address, editable: true },
  { key: 'Rekening gaji', label: 'Rekening gaji', value: (e) => `${e.sensitive.bankName} · ${e.sensitive.bankAccount}`, editable: true, hint: 'Rekening baru dicek HR dulu sebelum dipakai untuk gaji.' },
  { key: 'NIK', label: 'NIK KTP', value: (e) => e.sensitive.nik, editable: false, hint: 'Disembunyikan demi keamanan. Hubungi HR kalau ada yang salah.' },
];

export function SayaView() {
  const me = useMyEmployee();
  const lookups = useHrLookups();
  const today = lookups.data?.today ?? '';
  const month = useMyDays(today ? `${today.slice(0, 8)}01` : '', today ? addDays(today, -1) : '');
  const reqs = useMyRequests();
  const notes = useMyNotifications();
  const [editing, setEditing] = useState<string | null>(null);
  const e = me.data;
  const days = (month.data ?? []).filter((d) => d.shiftId);
  const onTime = days.filter((d) => d.status === 'HADIR').length;
  const late = days.filter((d) => d.status === 'TERLAMBAT').length;
  const pendingData = (reqs.data ?? []).filter((r) => r.kind === 'DATA' && r.status === 'MENUNGGU');
  const pendingOf = (key: string) => pendingData.find((r) => r.data?.field === key);
  const filled = e ? FIELDS.filter((f) => f.value(e) && f.value(e) !== '—').length : 0;
  return (
    <PhoneScreen tint="#E7F0FF" label="Data saya">
      {!e ? (
        <p className="text-sm text-muted">Memuat…</p>
      ) : (
        <>
          <header className="flex items-center gap-3.5">
            <span aria-hidden className="flex h-16 w-16 items-center justify-center rounded-full text-lg font-semibold" style={{ background: avatarColor(e.name) }}>
              {initialsOf(e.name)}
            </span>
            <span className="min-w-0 flex-1">
              <h1 className="text-[22px] leading-7 font-semibold">{e.name}</h1>
              <span className="block text-[13px] text-muted">
                {e.positionName} · Toko {e.branchCode} · {e.code}
              </span>
            </span>
          </header>

          <div className="grid grid-cols-2 gap-2.5">
            <Link href="/absensi/ajukan" className="flex items-center gap-3 rounded-[20px] bg-primary px-3.5 py-3 text-primary-foreground" data-testid="my-leave">
              <Ring pct={((e.annualLeft ?? 0) / 12) * 100} size={46} color="#A3D30F" label={<span className="text-[13px] font-semibold text-white">{e.annualLeft ?? 0}</span>} />
              <span>
                <span className="block text-[11px] text-white/65">Sisa cuti tahunan</span>
                <span className="block text-[15px] font-semibold">{e.annualLeft ?? 0} hari</span>
              </span>
            </Link>
            <div className="flex items-center gap-3 rounded-[20px] bg-surface px-3.5 py-3" data-testid="my-attendance">
              <Ring pct={days.length ? (onTime / days.length) * 100 : 0} size={46} color="var(--color-success)" />
              <span>
                <span className="block text-[11px] text-muted">Tepat waktu bulan ini</span>
                <span className="block text-[15px] font-semibold">
                  {onTime} dari {days.length} hari
                </span>
                {late ? <span className="block text-[11px] text-warning">{late}× terlambat</span> : null}
              </span>
            </div>
          </div>

          <section aria-label="Pemberitahuan" className="flex flex-col gap-1.5">
            <p className="text-sm font-semibold">Pemberitahuan</p>
            {(notes.data ?? []).length === 0 ? <p className="rounded-2xl bg-surface px-3.5 py-3 text-sm text-muted">Belum ada pemberitahuan.</p> : null}
            {(notes.data ?? []).slice(0, 5).map((n) => {
              const body = (
                <>
                  <span aria-hidden className={clsx('mt-1 h-2.5 w-2.5 shrink-0 rounded-full', n.tone === 'ok' ? 'bg-success' : n.tone === 'bad' ? 'bg-danger' : n.tone === 'warn' ? 'bg-warning' : 'bg-ai')} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13.5px] font-semibold">{n.title}</span>
                    <span className="block text-xs leading-[17px] text-muted">{n.body}</span>
                  </span>
                  <span className="text-[11px] whitespace-nowrap text-muted">{fmtDate(n.at.slice(0, 10), { short: true, today })}</span>
                </>
              );
              return n.href ? (
                <Link key={n.id} href={n.href} className="flex items-start gap-2.5 rounded-2xl bg-surface px-3.5 py-2.5" data-testid="notification">
                  {body}
                </Link>
              ) : (
                <div key={n.id} className="flex items-start gap-2.5 rounded-2xl bg-surface px-3.5 py-2.5" data-testid="notification">
                  {body}
                </div>
              );
            })}
          </section>

          <section aria-label="Data diri" className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between">
              <p className="text-sm font-semibold">Data diri</p>
              <span className="text-[11px] text-muted">
                {filled} dari {FIELDS.length} lengkap
              </span>
            </div>
            <div className="divide-y divide-border overflow-hidden rounded-[20px] bg-surface">
              {FIELDS.map((f) => {
                const p = pendingOf(f.key);
                return (
                  <div key={f.key} className="px-3.5 py-2.5" data-testid="data-row">
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1">
                        <span className="block text-[11px] text-muted">{f.label}</span>
                        <span className="block truncate text-[13.5px]">{f.value(e)}</span>
                      </span>
                      {f.editable && !p && editing !== f.key ? (
                        <button type="button" onClick={() => setEditing(f.key)} className="rounded-full bg-background px-3 py-1 text-xs font-semibold" aria-label={`Ubah ${f.label}`}>
                          Ubah
                        </button>
                      ) : null}
                    </div>
                    {p ? <p className="mt-1 rounded-xl bg-warning-soft px-2.5 py-1.5 text-xs text-warning">Menunggu dicek HR: “{p.data!.to}”</p> : null}
                    {editing === f.key ? <ChangeForm field={f} from={f.value(e)} onClose={() => setEditing(null)} /> : f.hint && !p ? <p className="mt-0.5 text-[11px] text-muted">{f.hint}</p> : null}
                  </div>
                );
              })}
            </div>
          </section>

          <section aria-label="Pekerjaan" className="grid grid-cols-2 gap-px overflow-hidden rounded-[20px] bg-border text-[13px]">
            {[
              ['Status', EMPLOYMENT_TYPES[e.employmentType]],
              ['Masa kerja', tenureLabel(e.tenureMonths)],
              ['Mulai kerja', fmtDate(e.joinDate)],
              ['Atasan', e.supervisorName ?? '—'],
              ...(e.contract ? [['Kontrak berakhir', fmtDate(e.contract.end)] as [string, string]] : []),
              ['Cara absen', e.methods.map((m) => (m === 'HP' ? 'HP' : 'Mesin')).join(' & ')],
            ].map(([k, v]) => (
              <span key={k} className="bg-surface px-3.5 py-2.5">
                <span className="block text-[11px] text-muted">{k}</span>
                <span className="block font-medium">{v}</span>
              </span>
            ))}
          </section>
        </>
      )}
    </PhoneScreen>
  );
}

function ChangeForm({ field, from, onClose }: { field: Field; from: string; onClose: () => void }) {
  const submit = useSubmitDataChange();
  const [to, setTo] = useState('');
  return (
    <form
      className="mt-2 flex flex-col gap-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        submit.mutate({ field: field.key, from, to }, { onSuccess: onClose });
      }}
    >
      <input autoFocus aria-label={`${field.label} baru`} value={to} onChange={(ev) => setTo(ev.target.value)} placeholder={`${field.label} baru`} className="h-10 rounded-xl bg-background px-3 text-[13.5px] outline-none focus:shadow-[0_0_0_2px_var(--color-ai)]" />
      <p className="text-[11px] text-muted">Data baru berlaku setelah dicek HR. Kamu dapat pemberitahuan di sini.</p>
      {submit.error ? (
        <p role="alert" className="text-xs text-danger">
          {(submit.error as Error).message}
        </p>
      ) : null}
      <div className="flex gap-2">
        <button type="button" onClick={onClose} className="h-9 flex-1 rounded-full bg-background text-[13px]">
          Batal
        </button>
        <button type="submit" disabled={submit.isPending} className="h-9 flex-1 rounded-full bg-primary text-[13px] font-semibold text-primary-foreground">
          Kirim ke HR
        </button>
      </div>
    </form>
  );
}
