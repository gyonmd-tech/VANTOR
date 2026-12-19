'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { DEMO_ACCOUNTS, DEMO_PASSWORD, isDemo } from '@/lib/demo';
import { api, ApiError } from '@/lib/api';

/** Public demo: one click signs in as a role, so visitors never need to type a password. */
export function DemoAccounts() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The router keeps this page's state while it is hidden: after signing out and coming back, the
  // button clicked last would still read "masuk…" with every role disabled. Reset when hidden.
  useEffect(
    () => () => {
      setBusy(null);
      setError(null);
    },
    [],
  );
  if (!isDemo || !DEMO_PASSWORD) return null;
  const password = DEMO_PASSWORD;

  const signIn = async (username: string, landing?: string) => {
    setBusy(username);
    setError(null);
    try {
      await api('/auth/login', { method: 'POST', body: { username, password } });
      router.replace(landing ?? '/start');
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Tidak dapat terhubung ke server. Server demo mungkin sedang bangun, coba lagi dalam 1 menit.');
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="demo-accounts" className="w-full max-w-[420px] rounded-[24px] bg-white/85 p-5 shadow-[0_30px_80px_-40px_rgba(22,24,26,0.35)] backdrop-blur sm:p-6">
      <h1 id="demo-accounts" className="text-[20px] font-semibold tracking-tight">Coba Vantor sebagai…</h1>
      <p className="mt-1 text-[13px] text-[#5B6270]">
        Demo publik dengan data simulasi. Pilih peran untuk langsung masuk, tanpa kata sandi. Setiap peran melihat menu dan data yang berbeda.
      </p>
      <ul className="mt-3 grid gap-1.5">
        {DEMO_ACCOUNTS.map((a) => (
          <li key={a.username}>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void signIn(a.username, a.landing)}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#E3E6EC] bg-white px-3.5 py-2.5 text-left transition hover:border-[#0F141B] disabled:opacity-60"
            >
              <span>
                <span className="block text-[14px] font-medium">{a.role}</span>
                <span className="block text-[12px] text-[#5B6270]">{a.tryThis}</span>
              </span>
              <span className="shrink-0 font-mono text-[12px] text-[#5B6270]">{busy === a.username ? 'masuk…' : a.username}</span>
            </button>
          </li>
        ))}
      </ul>
      {error ? (
        <p role="alert" className="mt-3 rounded-xl bg-[#FDECEC] px-3.5 py-2.5 text-[13px] text-[#A32222]">
          {error}
        </p>
      ) : null}
    </section>
  );
}
