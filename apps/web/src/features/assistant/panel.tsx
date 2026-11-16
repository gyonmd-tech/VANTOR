'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { P } from '@vantor/contracts';
import { IconChevronRight, IconClose } from '@/components/icons';
import { useCan } from '@/features/auth/use-me';
import { AiMark } from '@/components/brand';
import { AssistantChat } from './chat';

/** "Tanya AI" side panel (spec A1): a short conversation without leaving the current screen. */
export function AskAiPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label="Tanya AI"
      className="fixed inset-y-0 right-0 left-auto m-0 h-full max-h-none w-[440px] max-w-full rounded-l-panel bg-background p-0 font-sans text-foreground backdrop:bg-black/30"
    >
      {open ? (
        <div className="flex h-full flex-col gap-3 p-4">
          <div className="flex items-center gap-2.5">
            <AiMark size={36} />
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-medium">Tanya AI</h2>
              <Link href={conversationId ? `/assistant?c=${conversationId}` : '/assistant'} onClick={onClose} className="inline-flex items-center text-xs text-muted hover:underline">
                Buka halaman Asisten AI
                <IconChevronRight size={12} />
              </Link>
            </div>
            {conversationId ? (
              <button type="button" onClick={() => setConversationId(null)} className="h-9 rounded-full bg-surface px-3 text-[13px]">
                Baru
              </button>
            ) : null}
            <button type="button" onClick={onClose} aria-label="Tutup" className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface">
              <IconClose size={16} />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col rounded-panel bg-surface p-4">
            <AssistantChat conversationId={conversationId} onConversation={setConversationId} compact autoFocus />
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

/** The "Tanya AI" button + its panel; renders nothing without `assistant.chat.use`. */
export function AskAiButton({ variant = 'pill', className }: { variant?: 'pill' | 'icon' | 'link'; className?: string }) {
  const can = useCan(P.assistant.use);
  const [open, setOpen] = useState(false);
  if (!can) return null;
  return (
    <>
      {variant === 'icon' ? (
        <button type="button" onClick={() => setOpen(true)} data-testid="ask-ai" aria-label="Tanya AI" title="Tanya AI (Ctrl J)" className={clsx('inline-flex h-11 w-11 items-center justify-center rounded-full border border-ai/30 bg-surface hover:bg-ai-soft', className)}>
          <AiMark size={24} />
        </button>
      ) : variant === 'link' ? (
        <button type="button" onClick={() => setOpen(true)} className={clsx('inline-flex items-center gap-1.5 text-[13px] font-medium text-ai-ink hover:underline', className)}>
          <AiMark size={18} />
          Tanya AI
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} data-testid="ask-ai" className={clsx('flex h-11 w-full items-center gap-2.5 rounded-full border border-ai/30 bg-surface pr-3.5 pl-2.5 text-sm font-semibold text-ai-ink hover:bg-ai-soft', className)}>
          <AiMark size={26} />
          <span className="flex-1 text-left">Tanya AI</span>
          <kbd className="font-mono text-[11px] font-medium text-muted">Ctrl J</kbd>
        </button>
      )}
      <AskAiPanel open={open} onClose={() => setOpen(false)} />
    </>
  );
}
