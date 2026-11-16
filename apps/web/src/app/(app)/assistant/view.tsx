'use client';

import clsx from 'clsx';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { PageHeader } from '@/components/kit';
import { IconPlus } from '@/components/icons';
import { useConversations } from '@/features/assistant/api';
import { AssistantChat } from '@/features/assistant/chat';
import { timeAgo } from '@/lib/format';

/** /assistant (spec A8): history on the left, the conversation on the right; one column on phones. */
export function AssistantView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const current = params.get('c');
  const list = useConversations();
  const [showHistory, setShowHistory] = useState(false);
  const pick = (id: string | null) => {
    router.replace(id ? `${pathname}?c=${id}` : pathname, { scroll: false });
    setShowHistory(false);
  };

  const history = (
    <nav aria-label="Riwayat percakapan" className="flex min-h-0 flex-col gap-1 overflow-y-auto">
      <button type="button" onClick={() => pick(null)} className={clsx('mb-1 inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium', current ? 'bg-surface-2' : 'bg-primary text-primary-foreground')}>
        <IconPlus size={14} />
        Percakapan baru
      </button>
      {list.isLoading ? <p className="px-2 text-xs text-muted">Memuat…</p> : null}
      {list.data?.length === 0 ? <p className="px-2 text-xs text-muted">Belum ada percakapan.</p> : null}
      {list.data?.map((c) => (
        <button key={c.id} type="button" onClick={() => pick(c.id)} aria-current={c.id === current ? 'true' : undefined} className={clsx('shrink-0 rounded-card px-3 py-2 text-left', c.id === current ? 'bg-surface-2' : 'hover:bg-surface-2')}>
          <span className="block truncate text-sm">{c.title}</span>
          <span className="block text-[11px] text-muted">{timeAgo(c.updatedAt)}</span>
        </button>
      ))}
    </nav>
  );

  return (
    <div className="flex h-[calc(100dvh-5.5rem)] flex-col gap-4 md:h-[calc(100dvh-2.5rem)]">
      <PageHeader
        title="Asisten AI"
        description="Tanya data perusahaan dengan bahasa sehari-hari. Jawaban memakai data yang boleh Anda lihat, lengkap dengan sumber dan waktunya."
        actions={
          <button type="button" onClick={() => setShowHistory((v) => !v)} className="inline-flex h-10 items-center rounded-full bg-surface px-3.5 text-[13px] md:hidden" aria-expanded={showHistory}>
            Riwayat
          </button>
        }
      />
      <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-[260px_minmax(0,1fr)]">
        <aside className={clsx('min-h-0 flex-col rounded-panel bg-surface p-3', showHistory ? 'flex max-h-72 md:max-h-none' : 'hidden md:flex')}>{history}</aside>
        <section className={clsx('min-h-0 flex-col rounded-panel bg-surface p-4 md:p-5', showHistory ? 'hidden md:flex' : 'flex')}>
          <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">
            <AssistantChat conversationId={current} onConversation={(id) => router.replace(`${pathname}?c=${id}`, { scroll: false })} autoFocus />
          </div>
        </section>
      </div>
    </div>
  );
}
