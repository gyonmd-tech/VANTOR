'use client';

import clsx from 'clsx';
import { useMemo, useState } from 'react';
import type { AssistantConversationSummary } from '@vantor/contracts';
import { IconPlus, IconSearch } from '@/components/icons';
import { timeAgo } from '@/lib/format';
import { useConversations } from './api';

const jakartaDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);
const DAY = 86_400_000;

/** Conversations by Jakarta day: Hari ini, Kemarin, 7 hari terakhir, Lebih lama (U6). */
export function groupConversations(list: AssistantConversationSummary[], now = new Date()): { label: string; items: AssistantConversationSummary[] }[] {
  const today = jakartaDay(now);
  const yesterday = jakartaDay(new Date(now.getTime() - DAY));
  const weekAgo = jakartaDay(new Date(now.getTime() - 7 * DAY));
  const groups = [
    { label: 'Hari ini', items: [] as AssistantConversationSummary[] },
    { label: 'Kemarin', items: [] as AssistantConversationSummary[] },
    { label: '7 hari terakhir', items: [] as AssistantConversationSummary[] },
    { label: 'Lebih lama', items: [] as AssistantConversationSummary[] },
  ];
  for (const c of list) {
    const d = jakartaDay(new Date(c.updatedAt));
    groups[d === today ? 0 : d === yesterday ? 1 : d > weekAgo ? 2 : 3]!.items.push(c);
  }
  return groups.filter((g) => g.items.length);
}

/** The asker's conversations (page: right column; panel: the Riwayat view). */
export function HistoryList({ current, onPick, onNew, className }: { current: string | null; onPick: (id: string) => void; onNew?: () => void; className?: string }) {
  const list = useConversations();
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const t = q.trim().toLowerCase();
    return groupConversations((list.data ?? []).filter((c) => !t || c.title.toLowerCase().includes(t)));
  }, [list.data, q]);
  return (
    <nav aria-label="Riwayat percakapan" className={clsx('flex min-h-0 flex-col', className)}>
      <div className="flex shrink-0 items-center justify-between px-1.5 pb-2.5">
        <h2 className="text-base font-semibold">Riwayat</h2>
        {onNew ? (
          <button type="button" onClick={onNew} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary pr-3.5 pl-3 text-[13px] font-medium text-primary-foreground">
            <IconPlus size={15} />
            Baru
          </button>
        ) : null}
      </div>
      <label className="mb-2 flex h-10 shrink-0 items-center gap-2 rounded-full bg-background px-3.5 text-muted focus-within:ring-2 focus-within:ring-ai/25">
        <IconSearch size={15} />
        <span className="sr-only">Cari percakapan</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari percakapan" className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted focus-visible:outline-none" />
      </label>
      <div className="scrollbar-hover -mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        {list.isLoading ? <p className="px-2.5 py-2 text-xs text-muted">Memuat…</p> : null}
        {list.data && groups.length === 0 ? <p className="px-2.5 py-2 text-xs text-muted">{q ? 'Tidak ada percakapan yang cocok.' : 'Belum ada percakapan.'}</p> : null}
        {groups.map((g) => (
          <div key={g.label} className="mb-2">
            <p className="px-2.5 pt-2 pb-1 text-xs font-medium text-muted">{g.label}</p>
            {g.items.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onPick(c.id)}
                aria-current={c.id === current ? 'true' : undefined}
                className={clsx('block w-full rounded-[14px] px-3 py-2.5 text-left', c.id === current ? 'bg-ai-soft' : 'hover:bg-background')}
              >
                <span className={clsx('block truncate text-sm', c.id === current && 'font-medium')}>{c.title}</span>
                <span className="block text-xs text-muted">{timeAgo(c.updatedAt)}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </nav>
  );
}
