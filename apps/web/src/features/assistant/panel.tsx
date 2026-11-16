'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { P } from '@vantor/contracts';
import { AiMark } from '@/components/brand';
import { IconClose, IconExpand, IconHistory, IconPlus } from '@/components/icons';
import { useCan } from '@/features/auth/use-me';
import { useActiveWorkspace } from '@/features/workspace/workspace';
import { useAssistantQuota } from './api';
import { AssistantChat } from './chat';
import { HistoryList } from './history';

type AskAi = { open: () => void; close: () => void; isOpen: boolean };
const Ctx = createContext<AskAi>({ open: () => {}, close: () => {}, isOpen: false });

/** Opens the Tanya AI panel from anywhere (buttons, Kantor 3D narrator, Ctrl J). */
export const useAskAi = () => useContext(Ctx);

/**
 * One Tanya AI panel for the whole app (v0.10.2 U5, ADR-036): its conversation survives closing
 * the panel until the page reloads; Ctrl/⌘ J toggles it for people who may use the assistant.
 */
export function AskAiProvider({ children }: { children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const can = useCan(P.assistant.use);
  const open = useCallback(() => {
    setMounted(true);
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  useEffect(() => {
    if (!can) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        if (isOpen) close();
        else open();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [can, isOpen, open, close]);
  const value = useMemo(() => ({ open, close, isOpen }), [open, close, isOpen]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {mounted && can ? <AskAiPanel open={isOpen} onClose={close} /> : null}
    </Ctx.Provider>
  );
}

/**
 * The floating panel: a modal <dialog> (background inert, focus trapped, Esc closes) with the
 * page behind locked from scrolling; focus returns to whatever opened it.
 */
function AskAiPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [view, setView] = useState<'chat' | 'history'>('chat');
  const { active } = useActiveWorkspace();
  const quota = useAssistantQuota(open);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open) {
      if (!d.open) {
        opener.current = document.activeElement;
        d.showModal();
      }
      // Every run (not only the first): a re-run's cleanup has just released it.
      document.documentElement.style.overflow = 'hidden';
      return () => {
        document.documentElement.style.overflow = '';
      };
    }
    if (d.open) d.close();
    document.documentElement.style.overflow = '';
    (opener.current as HTMLElement | null)?.focus?.();
  }, [open]);
  const q = quota.data;
  const iconBtn = 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-background text-muted hover:text-foreground';
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-label="Tanya AI"
      className={clsx(
        'fixed m-0 max-h-none max-w-none overflow-hidden bg-surface p-0 text-foreground shadow-pop backdrop:bg-[#0f141b]/35',
        'inset-x-0 top-auto bottom-0 h-[92dvh] w-full rounded-t-panel',
        'md:inset-y-4 md:right-4 md:left-auto md:h-auto md:w-[480px] md:rounded-panel',
        open && 'animate-[panel-in_.25s_cubic-bezier(.2,.8,.2,1)] motion-reduce:animate-none',
      )}
    >
      {open ? (
        <div className="flex h-full flex-col">
          <header className="flex shrink-0 items-center gap-2.5 py-4 pr-4 pl-5">
            <AiMark size={36} />
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold">Tanya AI</h2>
              <p className="text-xs text-muted">{q ? `Sisa ${Math.max(0, q.limitToday - q.usedToday)} dari ${q.limitToday} hari ini` : ' '}</p>
            </div>
            <button type="button" onClick={() => setView(view === 'history' ? 'chat' : 'history')} aria-label="Riwayat percakapan" aria-pressed={view === 'history'} title="Riwayat" className={clsx(iconBtn, view === 'history' && 'bg-ai-soft text-ai-ink')}>
              <IconHistory size={17} />
            </button>
            <button
              type="button"
              onClick={() => {
                setConversationId(null);
                setView('chat');
              }}
              aria-label="Percakapan baru"
              title="Percakapan baru"
              className={iconBtn}
            >
              <IconPlus size={17} />
            </button>
            <Link href={conversationId ? `/assistant?c=${conversationId}` : '/assistant'} onClick={onClose} aria-label="Buka halaman Asisten AI" title="Buka halaman penuh" className={iconBtn}>
              <IconExpand size={16} />
            </Link>
            <button type="button" onClick={onClose} aria-label="Tutup" title="Tutup (Esc)" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
              <IconClose size={16} />
            </button>
          </header>
          {view === 'history' ? (
            <HistoryList
              current={conversationId}
              onPick={(id) => {
                setConversationId(id);
                setView('chat');
              }}
              className="flex-1 px-4 pb-4"
            />
          ) : (
            <div className="flex min-h-0 flex-1 flex-col pb-3">
              <AssistantChat conversationId={conversationId} onConversation={setConversationId} workspace={active?.id} compact autoFocus />
            </div>
          )}
        </div>
      ) : null}
    </dialog>
  );
}

/** The "Tanya AI" button; renders nothing without `assistant.chat.use`. */
export function AskAiButton({ variant = 'pill', className }: { variant?: 'pill' | 'icon' | 'link'; className?: string }) {
  const can = useCan(P.assistant.use);
  const { open } = useAskAi();
  if (!can) return null;
  if (variant === 'icon') {
    return (
      <button type="button" onClick={open} data-testid="ask-ai" aria-label="Tanya AI" title="Tanya AI (Ctrl J)" className={clsx('inline-flex h-11 w-11 items-center justify-center rounded-full border border-ai/30 bg-surface hover:bg-ai-soft', className)}>
        <AiMark size={24} />
      </button>
    );
  }
  if (variant === 'link') {
    return (
      <button type="button" onClick={open} className={clsx('inline-flex items-center gap-1.5 text-[13px] font-medium text-ai-ink hover:underline', className)}>
        <AiMark size={18} />
        Tanya AI
      </button>
    );
  }
  return (
    <button type="button" onClick={open} data-testid="ask-ai" className={clsx('flex h-11 w-full items-center gap-2.5 rounded-full border border-ai/30 bg-surface pr-3.5 pl-2.5 text-sm font-semibold text-ai-ink hover:bg-ai-soft', className)}>
      <AiMark size={26} />
      <span className="flex-1 text-left">Tanya AI</span>
      <kbd className="font-mono text-[11px] font-medium text-muted">Ctrl J</kbd>
    </button>
  );
}
