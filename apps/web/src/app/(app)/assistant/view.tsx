'use client';

import clsx from 'clsx';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { AiMark } from '@/components/brand';
import { IconClose, IconHistory } from '@/components/icons';
import { useAssistantQuota } from '@/features/assistant/api';
import { AssistantChat } from '@/features/assistant/chat';
import { HistoryList } from '@/features/assistant/history';
import { useActiveWorkspace } from '@/features/workspace/workspace';

/**
 * /assistant (v0.10.2 U6): conversation in the middle, history on the right; the page is exactly
 * one screen tall — only the conversation and the history scroll. Under 1100 px the history
 * becomes a panel behind a button.
 */
export function AssistantView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const current = params.get('c');
  const quota = useAssistantQuota();
  const { active } = useActiveWorkspace();
  const [showHistory, setShowHistory] = useState(false);
  const pick = (id: string | null) => {
    router.replace(id ? `${pathname}?c=${id}` : pathname, { scroll: false });
    setShowHistory(false);
  };
  const q = quota.data;

  return (
    <div className="flex h-[calc(100dvh-6rem)] flex-col gap-4 md:h-[calc(100dvh-3.75rem)]">
      <div className="flex shrink-0 items-center gap-3.5 px-1">
        <AiMark size={44} />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl leading-8 font-semibold tracking-tight">Asisten AI</h1>
          <p className="truncate text-[13px] text-muted">Hanya membaca data yang boleh Anda lihat, lengkap dengan sumber dan waktunya.</p>
        </div>
        {q ? <span className="hidden rounded-full bg-ai-soft px-3.5 py-1.5 text-[13px] font-medium text-ai-ink sm:inline">Sisa {Math.max(0, q.limitToday - q.usedToday)} dari {q.limitToday} hari ini</span> : null}
        <button type="button" onClick={() => setShowHistory(true)} aria-label="Riwayat percakapan" className="inline-flex h-10 items-center gap-1.5 rounded-full bg-surface px-3.5 text-[13px] font-medium shadow-card min-[1100px]:hidden">
          <IconHistory size={16} />
          Riwayat
        </button>
      </div>
      <div className="flex min-h-0 flex-1 gap-4">
        <section aria-label="Percakapan" className="flex min-h-0 min-w-0 flex-1 flex-col rounded-panel bg-surface pt-5 pb-3 shadow-card">
          <AssistantChat conversationId={current} onConversation={(id) => router.replace(`${pathname}?c=${id}`, { scroll: false })} workspace={active?.id} autoFocus />
        </section>
        <aside className={clsx('w-[300px] shrink-0 flex-col rounded-panel bg-surface p-3 shadow-card', 'hidden min-[1100px]:flex')}>
          <HistoryList current={current} onPick={pick} onNew={() => pick(null)} className="flex-1" />
        </aside>
      </div>
      {showHistory ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#0f141b]/35 p-3 min-[1100px]:hidden" onClick={() => setShowHistory(false)}>
          <div role="dialog" aria-label="Riwayat percakapan" className="flex h-full w-[340px] max-w-full flex-col rounded-panel bg-surface p-3 shadow-pop" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => setShowHistory(false)} aria-label="Tutup riwayat" className="mb-1 ml-auto inline-flex h-9 w-9 items-center justify-center rounded-full bg-background">
              <IconClose size={16} />
            </button>
            <HistoryList current={current} onPick={pick} onNew={() => pick(null)} className="flex-1" />
          </div>
        </div>
      ) : null}
    </div>
  );
}
