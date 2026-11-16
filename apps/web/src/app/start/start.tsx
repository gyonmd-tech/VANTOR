'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { WorkspaceDef } from '@vantor/contracts';
import { VantorLogo } from '@/components/brand';
import { useMe } from '@/features/auth/use-me';
import { roleLabel } from '@/features/dashboard/roles';
import { useAttention, type Attention } from '@/features/workspace/attention';
import { useMyWorkspaces, useSetWorkspacePref, useWorkspacePref, WorkspaceGlyph } from '@/features/workspace/workspace';
import { api, ApiError } from '@/lib/api';
import { useApprovalCount } from '@/features/admin/api';

const greeting = () => {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Jakarta' }).format(new Date()));
  return h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 19 ? 'Selamat sore' : 'Selamat malam';
};

/** Card surface (canvas artboard 20): bold color, light from the top-left, depth bottom-right, a fine edge. */
function surface(w: WorkspaceDef) {
  const light = w.ink === '#16181A';
  const sheen = light ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.24)';
  const shade = light ? 'rgba(22,24,26,0.10)' : 'rgba(0,0,0,0.26)';
  return {
    backgroundColor: w.color,
    backgroundImage: `radial-gradient(120% 90% at 12% 0%, ${sheen} 0%, rgba(255,255,255,0) 52%), radial-gradient(110% 90% at 100% 100%, ${shade} 0%, rgba(0,0,0,0) 58%)`,
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.35), inset 0 0 0 1px rgba(255,255,255,0.10), 0 26px 50px -26px rgba(22,24,26,0.60)',
    color: w.ink,
  } as const;
}

function WorkspaceCard({ w, att, last, onOpen }: { w: WorkspaceDef; att?: Attention; last: boolean; onOpen: () => void }) {
  const light = w.ink === '#16181A';
  const panel = light ? 'rgba(22,24,26,0.08)' : 'rgba(0,0,0,0.22)';
  return (
    <Link
      href={w.home}
      onClick={onOpen}
      data-testid={`workspace-${w.id}`}
      className="group relative flex aspect-square flex-col items-center gap-2 overflow-hidden rounded-[28px] px-3 pt-4 pb-3 text-center outline-offset-2 transition-transform hover:-translate-y-0.5 focus-visible:outline-3 focus-visible:outline-foreground sm:gap-3 sm:px-[22px] sm:pt-6 sm:pb-5"
      style={surface(w)}
    >
      <span aria-hidden className="pointer-events-none absolute -right-10 -bottom-10 rotate-[-12deg] sm:-right-16 sm:-bottom-16" style={{ opacity: light ? 0.07 : 0.11 }}>
        <WorkspaceGlyph icon={w.icon} size={280} stroke={1.2} />
      </span>
      {last ? (
        <span className="absolute top-3.5 right-3.5 z-[1] hidden rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap sm:inline" style={{ background: light ? '#16181A' : '#FFFFFF', color: light ? '#FFFFFF' : '#16181A' }}>
          Terakhir dipakai
        </span>
      ) : null}
      {last ? <span aria-hidden className="absolute top-3 right-3 h-2.5 w-2.5 rounded-full sm:hidden" style={{ background: light ? '#16181A' : '#FFFFFF' }} /> : null}
      <span className="relative flex flex-1 items-center justify-center" style={{ filter: `drop-shadow(0 10px 18px rgba(0,0,0,${light ? 0.18 : 0.28}))` }}>
        <span className="sm:hidden">
          <WorkspaceGlyph icon={w.icon} size={52} stroke={1.5} />
        </span>
        <span className="hidden sm:inline">
          <WorkspaceGlyph icon={w.icon} size={92} stroke={1.4} />
        </span>
      </span>
      <span className="relative flex flex-col gap-1">
        <span className="text-base font-semibold tracking-tight sm:text-2xl">
          <span className="sm:hidden">{w.short}</span>
          <span className="hidden sm:inline">{w.name}</span>
        </span>
        <span className="hidden text-[13px] leading-snug sm:block">{w.description}</span>
      </span>
      {/* Phone: one short status; desktop: the attention panel. */}
      <span className="relative rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap sm:hidden" style={{ background: light ? 'rgba(22,24,26,0.10)' : 'rgba(0,0,0,0.24)' }}>
        {att?.short ?? 'Buka'}
      </span>
      <span className="relative hidden flex-col gap-1.5 self-stretch rounded-2xl p-3 sm:flex" style={{ background: panel }}>
        {att?.main ? (
          <span className="flex flex-wrap items-baseline justify-center gap-2">
            <span className="tabular text-[32px] leading-none font-light">{att.main.n}</span>
            <span className="text-sm leading-snug font-medium">{att.main.label}</span>
          </span>
        ) : (
          <span className="flex items-center justify-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full" style={{ background: w.ink }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={w.color} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M20 6 9 17l-5-5" />
              </svg>
            </span>
            <span className="text-[15px] font-medium">{att ? 'Semua beres' : 'Siap dibuka'}</span>
          </span>
        )}
        {att?.sub ? <span className="text-xs">{att.sub}</span> : null}
      </span>
      <span className="relative hidden items-center gap-2 text-sm font-semibold sm:inline-flex">
        Buka {w.short}
        <span aria-hidden className="text-lg transition-transform group-hover:translate-x-0.5">
          →
        </span>
      </span>
    </Link>
  );
}

/** After signing in (ADR-032): choose where to work. One workspace → straight there. */
export function Start() {
  const router = useRouter();
  const qc = useQueryClient();
  const { data: me, error: meError } = useMe();
  const all = useMyWorkspaces();
  // An expired session: back to the sign-in page (the app shell does the same), not an empty page.
  useEffect(() => {
    if (meError instanceof ApiError && meError.status === 401) router.replace('/login?expired=1&next=%2Fstart');
  }, [meError, router]);
  const pref = useWorkspacePref(all.length > 1);
  const save = useSetWorkspacePref();
  const att = useAttention(all);
  const approvals = useApprovalCount();
  const pending = approvals.data?.pending ?? 0;
  const [q, setQ] = useState('');
  useEffect(() => {
    if (me && all.length === 1) router.replace(all[0]!.home);
  }, [me, all, router]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? all.filter((w) => `${w.name} ${w.description}`.toLowerCase().includes(t)) : all;
  }, [q, all]);
  const today = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' }).format(new Date());
  async function logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    qc.clear();
    router.replace('/login');
  }
  return (
    <main className="min-h-dvh bg-background px-4 pt-5 pb-10 sm:px-6 sm:pt-8">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-6 sm:gap-7">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <VantorLogo height={24} />
          <div className="flex items-center gap-2.5 rounded-full bg-surface py-1.5 pr-1.5 pl-3.5">
            <span className="text-[13px]">
              <b className="font-medium">{me?.fullName ?? '…'}</b> <span className="text-muted">· {me ? roleLabel(me.roles) : ''}</span>
            </span>
            <button type="button" onClick={() => void logout()} className="h-9 rounded-full bg-surface-2 px-3.5 text-[13px] font-medium">
              Keluar
            </button>
          </div>
        </header>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm text-muted">{today}</p>
            <h1 className="mt-1 text-[28px] leading-tight font-light tracking-tight sm:text-[40px]">
              {greeting()}, {me?.fullName.split(' ')[0] ?? ''}. Mau kerja di mana?
            </h1>
          </div>
          <label className="flex h-11 min-w-[200px] flex-[0_1_300px] items-center gap-2.5 rounded-full bg-surface px-4">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="text-muted" aria-hidden>
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <span className="sr-only">Cari ruang kerja</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari ruang kerja" className="min-w-0 flex-1 bg-transparent text-sm outline-none" style={{ outline: 'none' }} />
          </label>
        </div>
        {pending > 0 ? (
          <Link href="/approvals" className="flex items-center gap-3 self-start rounded-full bg-accent py-1.5 pr-4 pl-1.5 text-sm font-medium text-accent-foreground hover:brightness-[0.98]">
            <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-full bg-primary px-2 text-[13px] font-semibold text-accent">{pending}</span>
            {pending} menunggu persetujuan Anda
            <span aria-hidden>→</span>
          </Link>
        ) : null}
        <section aria-label="Ruang kerja" className="grid grid-cols-2 gap-2.5 sm:grid-cols-[repeat(auto-fill,minmax(300px,1fr))] sm:gap-4">
          {shown.map((w) => (
            <WorkspaceCard key={w.id} w={w} att={att[w.id]} last={pref.data?.lastWorkspace === w.id} onOpen={() => save.mutate({ lastWorkspace: w.id })} />
          ))}
        </section>
        {all.length > 1 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-surface-2 px-4.5 py-3.5">
            <label className="flex items-center gap-2.5 text-sm">
              <input type="checkbox" className="h-[18px] w-[18px] accent-foreground" checked={pref.data?.openLastOnLogin ?? true} onChange={(e) => save.mutate({ openLastOnLogin: e.target.checked })} />
              Langsung buka ruang kerja terakhir saat masuk
            </label>
            <span className="text-[13px] text-muted">Pindah kapan saja lewat nama ruang kerja di kepala menu samping.</span>
          </div>
        ) : null}
      </div>
    </main>
  );
}
