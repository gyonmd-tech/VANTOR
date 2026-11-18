'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { MODULES, workspaceOfPath } from '@vantor/contracts';
import { parseOff, useModulesOffKey } from './preview-store';

/** A page of a switched-off module says so instead of showing half a module (ADR-037, preview). */
export function ModuleGate({ children }: { children: ReactNode }) {
  const path = usePathname() ?? '';
  const off = parseOff(useModulesOffKey());
  const ws = off.length ? workspaceOfPath(path) : null;
  const mod = ws ? MODULES.find((m) => off.includes(m.id) && m.workspaces.includes(ws)) : undefined;
  if (!mod) return <>{children}</>;
  return (
    <section aria-label="Modul dimatikan" className="mx-auto mt-10 flex max-w-md flex-col items-center gap-3 rounded-panel bg-surface px-6 py-8 text-center" data-testid="module-off">
      <span aria-hidden className="h-3 w-3 rounded-full" style={{ background: mod.color }} />
      <h1 className="text-xl font-semibold">Modul {mod.name} sedang dimatikan</h1>
      <p className="text-sm text-muted">Datanya tetap tersimpan. Admin bisa menyalakannya lagi di Administrasi › Modul.</p>
      <Link href="/admin/modules" className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
        Buka Administrasi › Modul
      </Link>
    </section>
  );
}
