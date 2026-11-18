'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { workspaceOfPath, workspacesFor, WORKSPACES, type WorkspaceDef, type WorkspaceIcon, type WorkspaceId, type WorkspacePrefDto, type WorkspacePrefInput } from '@vantor/contracts';
import { useMe } from '@/features/auth/use-me';
import { api } from '@/lib/api';

const LOCAL = 'vantor.workspace';
const readLocal = (): WorkspaceId | null => {
  try {
    return (localStorage.getItem(LOCAL) as WorkspaceId | null) ?? null;
  } catch {
    return null;
  }
};
const writeLocal = (id: WorkspaceId) => {
  try {
    localStorage.setItem(LOCAL, id);
  } catch {
    /* storage blocked: the server preference still remembers */
  }
};

export const useWorkspacePref = (enabled = true) => useQuery({ queryKey: ['me', 'workspace'], queryFn: () => api<WorkspacePrefDto>('/me/workspace'), enabled, staleTime: 60_000 });

export function useSetWorkspacePref() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: WorkspacePrefInput) => api<WorkspacePrefDto>('/me/workspace', { method: 'PUT', body }),
    onSuccess: (d) => qc.setQueryData(['me', 'workspace'], d),
  });
}

/** Workspaces the signed-in person may open (ADR-032; display only, the API checks permissions). */
export function useMyWorkspaces(): WorkspaceDef[] {
  const { data: me } = useMe();
  return useMemo(() => (me ? workspacesFor(me.permissions) : []), [me]);
}

/**
 * The active workspace: the one the current page belongs to; on shared pages (dashboard, approvals,
 * profile) the last one used. Opening a page of another workspace makes it active and is remembered.
 */
export function useActiveWorkspace(): { active: WorkspaceDef | null; all: WorkspaceDef[] } {
  const pathname = usePathname();
  const all = useMyWorkspaces();
  const pref = useWorkspacePref(all.length > 1);
  const save = useSetWorkspacePref();
  const fromPath = pathname ? workspaceOfPath(pathname) : null;
  const id = (fromPath && all.some((w) => w.id === fromPath) ? fromPath : null) ?? readLocalAllowed(all) ?? pref.data?.lastWorkspace ?? null;
  const active = all.find((w) => w.id === id) ?? (all.length === 1 ? all[0]! : null);
  const saved = useRef<string | null>(null);
  useEffect(() => {
    if (!fromPath || !all.some((w) => w.id === fromPath)) return;
    writeLocal(fromPath);
    if (pref.data && pref.data.lastWorkspace !== fromPath && saved.current !== fromPath) {
      saved.current = fromPath;
      save.mutate({ lastWorkspace: fromPath });
    }
  }, [fromPath, all, pref.data, save]);
  return { active, all };
}

function readLocalAllowed(all: WorkspaceDef[]): WorkspaceId | null {
  const v = typeof window === 'undefined' ? null : readLocal();
  return v && all.some((w) => w.id === v) ? v : null;
}

export const WORKSPACE_BY_ID = Object.fromEntries(WORKSPACES.map((w) => [w.id, w])) as Record<WorkspaceId, WorkspaceDef>;

const PATHS: Record<WorkspaceIcon, string> = {
  box: 'M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10',
  cart: 'M3 3h2l2.4 12.4a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.6L21 7H6',
  doc: 'M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 8h6M9 12h6M9 16h3',
  truck: 'M3 6h11v10H3zM14 10h4l3 3v3h-7M5 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0M15 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
  store: 'M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9h16M9 20v-6h6v6',
  pos: 'M5 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM7 20h10M12 16v4M7 8h4',
  book: 'M4 4h10a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4zM8 4v12',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  office: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12 4 7.5M8 9.8v4.4M16 9.8v4.4',
  chat: 'M6 3h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-6l-5 4v-4H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM12 6.5l1.1 2.4 2.4 1.1-2.4 1.1L12 13.5l-1.1-2.4L8.5 10l2.4-1.1z',
  people: 'M12.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0zM3 20a6 6 0 0 1 12 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a5 5 0 0 1 3 6',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 7v5l3 2',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1',
};

export function WorkspaceGlyph({ icon, size = 24, stroke = 1.6, color = 'currentColor' }: { icon: WorkspaceIcon; size?: number; stroke?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[icon]} />
    </svg>
  );
}
