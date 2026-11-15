'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { landingAfterLogin, loginSchema, type IdentityColor, type LoginInput, type Motif, type MeResponse, type UserCardDto, type WorkspacePrefDto } from '@vantor/contracts';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react';
import { useForm } from 'react-hook-form';
import { UserAvatar, UserBanner } from '@/components/identity';
import { roleLabel } from '@/features/dashboard/roles';
import { api, ApiError } from '@/lib/api';

/**
 * Sign-in (design 10–12). With "Ingat perangkat ini" the device keeps a short list of accounts
 * (name, role, colors — never the password) so the next sign-in is "Halo lagi, …" + password only.
 */
type Saved = { username: string; fullName: string; role: string; motif: Motif; color: IdentityColor };
const KEY = 'vantor.accounts';
const MAX_SAVED = 4;

const listeners = new Set<() => void>();
const read = () => {
  try {
    return localStorage.getItem(KEY) ?? '[]';
  } catch {
    return '[]';
  }
};
const write = (list: Saved[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_SAVED)));
  } catch {
    /* private mode: just don't remember */
  }
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
function useSaved(): Saved[] {
  const raw = useSyncExternalStore(subscribe, read, () => '[]');
  return useMemo(() => {
    try {
      const v = JSON.parse(raw) as unknown;
      return Array.isArray(v) ? (v as Saved[]).filter((a) => a && typeof a.username === 'string') : [];
    } catch {
      return [];
    }
  }, [raw]);
}

/** Wall clock for event handlers (kept outside the component for the React purity lint). */
const clock = () => Date.now();
const firstName = (n: string) => n.split(/\s+/)[0] ?? n;
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
const inputCls = 'h-12 w-full rounded-xl border border-[#D9DCE4] bg-white px-3.5 text-[15px] outline-none placeholder:text-[#9097A6] focus:border-[#0F141B] aria-[invalid=true]:border-[#D93A3A] disabled:bg-[#ECEEF3]';

function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {off ? <path d="M4 4l16 16" /> : null}
    </svg>
  );
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const uid = useId();
  const saved = useSaved();
  const [chosen, setChosen] = useState<string | null | undefined>(undefined); // undefined = default (first saved)
  const account = chosen === undefined ? saved[0] : saved.find((a) => a.username === chosen);
  const [error, setError] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [showPw, setShowPw] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [remember, setRemember] = useState<boolean | null>(null); // null = follow "is this account saved"
  const health = useQuery({ queryKey: ['health'], queryFn: () => api<{ status: string }>('/health'), retry: false, refetchInterval: 60_000 });

  const {
    register,
    handleSubmit,
    setValue,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({ resolver: zodResolver(loginSchema) });

  useEffect(() => {
    if (lockedUntil === null) return;
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n >= lockedUntil) {
        setLockedUntil(null);
        setError(null);
      }
    }, 1000);
    return () => clearInterval(t);
  }, [lockedUntil]);

  useEffect(() => {
    if (account) setValue('username', account.username);
  }, [account, setValue]);

  const secondsLeft = lockedUntil ? Math.max(0, Math.ceil((lockedUntil - now) / 1000)) : 0;
  const locked = lockedUntil !== null && secondsLeft > 0;
  const rememberOn = remember ?? !!account;

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      await api('/auth/login', { method: 'POST', body: values });
      if (rememberOn) {
        try {
          const me = await api<MeResponse>('/auth/me');
          const [card] = await api<UserCardDto[]>('/users/cards', { query: { ids: me.id } });
          const entry: Saved = { username: me.username, fullName: me.fullName, role: roleLabel(me.roles), motif: card?.motif ?? 'RAK', color: card?.color ?? 'LANGIT' };
          write([entry, ...saved.filter((a) => a.username !== me.username)]);
        } catch {
          /* remembering is a convenience only */
        }
      } else {
        write(saved.filter((a) => a.username !== values.username.trim()));
      }
      // ADR-032: where to go — `next`, the only workspace, the last one, or the workspace picker.
      // Driver-only accounts work on the phone page (M6).
      const only = (m: MeResponse, role: string) => m.roles.length > 0 && m.roles.every((r) => r === role);
      const target = await Promise.all([api<MeResponse>('/auth/me'), api<WorkspacePrefDto>('/me/workspace').catch(() => null)])
        .then(([m, pref]) =>
          only(m, 'DRIVER') ? '/driver' : landingAfterLogin({ next: params.get('next'), permissions: m.permissions, lastWorkspace: pref?.lastWorkspace ?? null, openLast: pref?.openLastOnLogin ?? true }),
        )
        .catch(() => '/start');
      router.replace(target);
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        const retry = Number(e.problem.meta?.retryAfterSec);
        if (e.problem.code === 'AUTH_RATE_LIMITED' && retry > 0) {
          const t = clock();
          setNow(t);
          setLockedUntil(t + retry * 1000);
        }
        setError(e.message);
      } else {
        setError('Tidak dapat terhubung ke server.');
      }
    }
  });

  const switchTo = (username: string | null) => {
    setChosen(username);
    setError(null);
    setRemember(null);
    setValue('password', '');
    if (username === null) {
      setValue('username', '');
      setTimeout(() => setFocus('username'), 0);
    } else {
      setTimeout(() => setFocus('password'), 0);
    }
  };
  const others = saved.filter((a) => a.username !== account?.username);

  return (
    <>
      <form onSubmit={onSubmit} noValidate className="w-full max-w-[420px] overflow-hidden rounded-[28px] bg-white shadow-[0_30px_80px_-40px_rgba(22,24,26,0.35)]">
        {account ? (
          <div className="relative">
            <UserBanner motif={account.motif} color={account.color} className="h-24" />
            <div className="-mt-10 flex justify-center">
              <UserAvatar name={account.fullName} color={account.color} size={80} ring decorative />
            </div>
          </div>
        ) : null}
        <div className={`flex flex-col gap-[18px] px-6 pb-7 sm:px-8 ${account ? 'pt-3' : 'pt-9'}`}>
          <div className="flex flex-col gap-1.5 text-center">
            <h1 className="text-[26px] font-medium tracking-[-0.01em]">{account ? `Halo lagi, ${firstName(account.fullName)}` : 'Selamat datang kembali'}</h1>
            <p className="text-sm text-[#5B6270]">
              {account ? (
                <>
                  <span className="font-mono">{account.username}</span> · {account.role}
                </>
              ) : (
                'Masuk ke Vantor ERP · PT Sumber Makmur Distribusi'
              )}
            </p>
          </div>

          {params.get('next') && !error ? <p className="rounded-xl bg-[#ECEEF3] px-3.5 py-2.5 text-[13px] text-[#3A414D]">Masuk dulu untuk melanjutkan ke halaman yang tadi dibuka.</p> : null}

          <div className={account ? 'sr-only' : 'flex flex-col gap-1.5'}>
            <label htmlFor={`${uid}-u`} className="text-[13px] font-medium">
              Username
            </label>
            {/* Password-manager extensions rewrite `autocomplete` before hydration; the server value is correct. */}
            <input id={`${uid}-u`} suppressHydrationWarning autoComplete="username" placeholder="mis. siti.rahma" autoFocus={!account} readOnly={!!account} tabIndex={account ? -1 : undefined} disabled={locked} aria-invalid={!!errors.username} className={inputCls} {...register('username')} />
            {errors.username ? <span className="text-xs text-[#D93A3A]">{errors.username.message}</span> : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${uid}-p`} className="text-[13px] font-medium">
              Kata sandi
            </label>
            <span className="relative flex">
              <input id={`${uid}-p`} suppressHydrationWarning type={showPw ? 'text' : 'password'} autoComplete="current-password" placeholder="••••••••" autoFocus={!!account} disabled={locked} aria-invalid={!!errors.password || (!!error && !locked)} className={`${inputCls} pr-12`} {...register('password')} />
              <button type="button" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'} aria-pressed={showPw} className="absolute top-1 right-1 inline-flex h-10 w-10 items-center justify-center rounded-[10px] text-[#5B6270] hover:bg-[#ECEEF3]">
                <EyeIcon off={showPw} />
              </button>
            </span>
            {errors.password ? <span className="text-xs text-[#D93A3A]">{errors.password.message}</span> : null}
          </div>

          <div className="flex items-center justify-between gap-3 text-[13px]">
            <label className="inline-flex items-center gap-2 text-[#3A414D]">
              <input type="checkbox" checked={rememberOn} onChange={(e) => setRemember(e.target.checked)} className="h-[18px] w-[18px] accent-[#0F141B]" />
              Ingat perangkat ini
            </label>
            <button type="button" onClick={() => setForgot((v) => !v)} aria-expanded={forgot} className="font-medium hover:underline">
              Lupa kata sandi?
            </button>
          </div>

          {forgot ? (
            <div className="rounded-2xl bg-[#ECEEF3] p-4 text-[13px] leading-relaxed text-[#3A414D]">
              <strong className="mb-1 block font-medium text-[#0F141B]">Kata sandi direset oleh Admin IT</strong>
              Hubungi Admin IT kantor pusat. Anda akan menerima kata sandi sementara — segera ganti di menu Profil saya › Keamanan setelah masuk.
            </div>
          ) : null}

          {locked ? (
            <div role="alert" className="flex flex-col items-center gap-1 rounded-2xl bg-[#FCE6E6] px-4 py-4 text-center text-[#A82626]">
              <p className="text-[13px]">Terlalu banyak percobaan. Coba lagi dalam</p>
              <p className="font-mono text-[28px] font-medium tabular-nums" aria-live="off">
                {mmss(secondsLeft)}
              </p>
            </div>
          ) : error ? (
            <p role="alert" className="rounded-xl bg-[#FCE6E6] px-3.5 py-3 text-[13px] text-[#A82626]">
              {error}
            </p>
          ) : null}

          <button type="submit" disabled={isSubmitting || locked} aria-busy={isSubmitting} className="inline-flex h-[50px] items-center justify-center gap-2 rounded-full bg-[#0F141B] text-[15px] font-medium text-white hover:opacity-90 disabled:opacity-50">
            {isSubmitting ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden="true" />
                Memeriksa…
              </>
            ) : (
              'Masuk'
            )}
          </button>

          {account ? (
            <div className="flex justify-center text-[13px]">
              <button type="button" onClick={() => switchTo(null)} className="font-medium hover:underline">
                Bukan {firstName(account.fullName)}? Ganti akun
              </button>
            </div>
          ) : (
            <p className="text-center text-[13px] text-[#5B6270]">
              Belum punya akun? Akun dibuat oleh <strong className="font-medium text-[#0F141B]">Admin IT</strong>.
            </p>
          )}
        </div>
      </form>

      {others.length > 0 || (!account && saved.length > 0) ? (
        <section aria-label="Akun di perangkat ini" className="flex w-full max-w-[420px] flex-col gap-2 rounded-[24px] bg-white/70 p-3 backdrop-blur">
          <p className="px-2 pt-1 text-xs text-[#5B6270]">{account ? 'Akun lain di perangkat ini' : 'Akun di perangkat ini'}</p>
          {(account ? others : saved).map((a) => (
            <div key={a.username} className="flex items-center gap-1 rounded-2xl hover:bg-white">
              <button type="button" onClick={() => switchTo(a.username)} className="flex min-w-0 flex-1 items-center gap-3 p-2 text-left">
                <UserAvatar name={a.fullName} color={a.color} size={40} decorative />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{a.fullName}</span>
                  <span className="block truncate text-xs text-[#5B6270]">{a.role}</span>
                </span>
              </button>
              <button
                type="button"
                aria-label={`Hapus ${a.fullName} dari perangkat ini`}
                title="Hapus dari perangkat ini"
                onClick={() => {
                  write(saved.filter((x) => x.username !== a.username));
                  if (chosen === a.username) setChosen(undefined);
                }}
                className="mr-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#5B6270] hover:bg-[#ECEEF3]"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
          ))}
        </section>
      ) : null}

      <p className="inline-flex items-center gap-2 text-xs text-[#3A414D]">
        <span className={`h-[7px] w-[7px] rounded-full ${health.isError ? 'bg-[#D93A3A]' : health.isSuccess ? 'bg-[#1A8147]' : 'bg-[#9097A6]'}`} aria-hidden="true" />
        {health.isError ? 'Server tidak terjangkau — periksa koneksi' : health.isSuccess ? 'Server normal · koneksi aman' : 'Memeriksa server…'}
      </p>
    </>
  );
}
