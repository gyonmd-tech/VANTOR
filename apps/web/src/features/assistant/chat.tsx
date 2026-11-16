'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ASK_MAX_CHARS, type AssistantErrorCode, type AssistantMessageDto, type AssistantSource, type AssistantTable } from '@vantor/contracts';
import { IconChevronRight } from '@/components/icons';
import { WorkspaceGlyph } from '@/features/workspace/workspace';
import { ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { askStream, useAssistantQuota, useConversation, useFeedback } from './api';

const ERROR_TITLE: Record<AssistantErrorCode, string> = {
  DISABLED: 'Asisten AI belum diaktifkan',
  NOT_CONFIGURED: 'Layanan AI belum tersambung',
  QUOTA_USER: 'Batas pertanyaan Anda hari ini habis',
  QUOTA_COMPANY: 'Batas perusahaan hari ini tercapai',
  PROVIDER: 'Layanan AI tidak menjawab',
  TOO_MANY_STEPS: 'Pertanyaan terlalu luas',
};

/** **bold** inside a line. */
function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>));
}

/** The model's text: paragraphs and "- " / "1. " lists; nothing else is interpreted (no HTML). */
function AnswerText({ text }: { text: string }) {
  const blocks = text.trim().split(/\n{2,}/);
  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {blocks.map((b, i) => {
        const lines = b.split('\n');
        if (lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l))) {
          return (
            <ul key={i} className="list-disc space-y-0.5 pl-5">
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, ''))}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className="whitespace-pre-wrap">
            {inline(b)}
          </p>
        );
      })}
    </div>
  );
}

function AnswerTable({ table }: { table: AssistantTable }) {
  return (
    <div className="overflow-hidden rounded-card border border-border">
      <div className="bg-surface-2 px-3 py-1.5 text-xs font-medium">{table.title}</div>
      {table.rows.length === 0 ? (
        <p className="px-3 py-2 text-xs text-muted">Tidak ada baris.</p>
      ) : (
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-muted">
                {table.columns.map((c) => (
                  <th key={c} className="px-3 py-1.5 font-normal whitespace-nowrap">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i} className="border-t border-border">
                  {r.map((v, j) => (
                    <td key={j} className={clsx('px-3 py-1.5 whitespace-nowrap', typeof v === 'number' || /^(Rp |-?\d)/.test(String(v ?? '')) ? 'text-right tabular-nums' : '')}>
                      {v ?? '–'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Sources({ sources }: { sources: AssistantSource[] }) {
  if (!sources.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
      {sources.map((s, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          <span>
            Sumber: {s.label}
            {s.dataAt ? ` · data per ${formatDateTime(s.dataAt)}` : ''}
          </span>
          {s.path ? (
            <Link href={s.path} className="inline-flex items-center font-medium text-foreground hover:underline">
              Buka
              <IconChevronRight size={12} />
            </Link>
          ) : null}
        </span>
      ))}
    </div>
  );
}

function Feedback({ m }: { m: AssistantMessageDto }) {
  const fb = useFeedback();
  const [value, setValue] = useState(m.feedback);
  const set = (v: 'up' | 'down') => {
    const next = value === v ? null : v;
    setValue(next);
    fb.mutate({ id: m.id, value: next }, { onError: () => setValue(m.feedback) });
  };
  const btn = (v: 'up' | 'down', label: string, glyph: string) => (
    <button type="button" onClick={() => set(v)} aria-label={label} aria-pressed={value === v} title={label} className={clsx('inline-flex h-7 w-7 items-center justify-center rounded-full text-sm', value === v ? 'bg-primary text-primary-foreground' : 'hover:bg-surface-2')}>
      {glyph}
    </button>
  );
  return (
    <div className="flex items-center gap-1">
      {btn('up', 'Jawaban membantu', '👍')}
      {btn('down', 'Jawaban kurang tepat', '👎')}
    </div>
  );
}

function Bubble({ m }: { m: AssistantMessageDto }) {
  if (m.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-[18px] rounded-br-md bg-primary px-3.5 py-2 text-sm whitespace-pre-wrap text-primary-foreground">{m.text}</div>
      </div>
    );
  }
  return (
    <div className="flex gap-2.5" data-testid="assistant-answer">
      <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white" style={{ background: '#4338CA' }} aria-hidden>
        <WorkspaceGlyph icon="chat" size={15} />
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <AnswerText text={m.text} />
        {m.tables.map((t, i) => (
          <AnswerTable key={i} table={t} />
        ))}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Sources sources={m.sources} />
          <Feedback m={m} />
        </div>
      </div>
    </div>
  );
}

function Thinking({ step }: { step: string | null }) {
  return (
    <div className="flex items-center gap-2.5 text-sm text-muted" role="status" aria-live="polite">
      <span className="inline-flex gap-1" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" style={{ animationDelay: `${i * 150}ms` }} />
        ))}
      </span>
      {step ?? 'Memahami pertanyaan…'}
    </div>
  );
}

function ErrorBox({ code, message }: { code: AssistantErrorCode | null; message: string }) {
  return (
    <div role="alert" className="rounded-card bg-warning-soft px-4 py-3 text-sm text-warning">
      {code ? <div className="font-medium">{ERROR_TITLE[code]}</div> : null}
      <div>{message}</div>
    </div>
  );
}

/**
 * The conversation with the Asisten AI (spec A7/A8): used by the /assistant page and the
 * "Tanya AI" side panel. `conversationId` null = a new conversation.
 */
export function AssistantChat({ conversationId, onConversation, compact, autoFocus }: { conversationId: string | null; onConversation: (id: string) => void; compact?: boolean; autoFocus?: boolean }) {
  const qc = useQueryClient();
  const quota = useAssistantQuota();
  const conv = useConversation(conversationId);
  const [messages, setMessages] = useState<AssistantMessageDto[]>([]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<{ code: AssistantErrorCode | null; message: string } | null>(null);
  const streaming = useRef(false);
  const ownId = useRef<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);

  // Load a conversation picked from the history (not the one this component is writing to).
  useEffect(() => {
    if (streaming.current || (conversationId && conversationId === ownId.current)) return;
    ownId.current = null;
    setMessages(conversationId ? (conv.data?.messages ?? []) : []);
    setError(null);
  }, [conversationId, conv.data]);

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    // Block body: newer Chrome returns a Promise from scrollIntoView, which must not become the cleanup.
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, busy, step, error]);

  async function ask(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setQuestion('');
    setError(null);
    setStep(null);
    setBusy(true);
    streaming.current = true;
    setMessages((m) => [...m, { id: `local-${Date.now()}`, role: 'user', text: q, tables: [], sources: [], feedback: null, createdAt: new Date().toISOString() }]);
    abort.current = new AbortController();
    try {
      await askStream(
        { question: q, conversationId: conversationId ?? undefined },
        (e) => {
          if (e.type === 'conversation') {
            ownId.current = e.id;
            if (e.id !== conversationId) onConversation(e.id);
          } else if (e.type === 'step') setStep(e.label);
          else if (e.type === 'answer') setMessages((m) => [...m, e.message]);
          else setError({ code: e.code, message: e.message });
        },
        abort.current.signal,
      );
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError({ code: null, message: e instanceof ApiError ? e.message : 'Tidak tersambung ke server. Coba lagi.' });
    } finally {
      streaming.current = false;
      setBusy(false);
      setStep(null);
      void qc.invalidateQueries({ queryKey: ['assistant'] });
    }
  }

  const q = quota.data;
  const left = q ? Math.max(0, q.limitToday - q.usedToday) : null;
  const disabled = q && !q.enabled;

  return (
    <div className={clsx('flex min-h-0 flex-1 flex-col', compact ? 'gap-3' : 'gap-4')}>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1" aria-live="polite">
        {messages.length === 0 && !busy ? (
          <div className="space-y-3 py-2">
            <p className="text-sm text-muted">Tanyakan data perusahaan yang boleh Anda lihat — penjualan, stok, piutang, status dokumen. Asisten hanya membaca; ia tidak bisa mengubah data.</p>
            {q?.examples.length ? (
              <div className="flex flex-col gap-1.5">
                {q.examples.map((ex) => (
                  <button key={ex} type="button" disabled={busy || !!disabled} onClick={() => void ask(ex)} className="rounded-card bg-surface-2 px-3 py-2 text-left text-sm hover:brightness-95 disabled:opacity-50">
                    {ex}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
        {conversationId && conv.isLoading && messages.length === 0 ? <p className="text-sm text-muted">Memuat percakapan…</p> : null}
        {messages.map((m) => (
          <Bubble key={m.id} m={m} />
        ))}
        {busy ? <Thinking step={step} /> : null}
        {error ? <ErrorBox code={error.code} message={error.message} /> : null}
        {disabled && !error ? <ErrorBox code="DISABLED" message="Admin perlu mengaktifkan dan menyambungkan layanan AI di Administrasi › Asisten AI." /> : null}
        <div ref={endRef} />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
        className="space-y-1.5"
      >
        <div className="flex items-end gap-2 rounded-[22px] border border-border bg-surface p-1.5 pl-4 focus-within:border-foreground">
          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value.slice(0, ASK_MAX_CHARS))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void ask(question);
              }
            }}
            rows={1}
            autoFocus={autoFocus}
            disabled={!!disabled}
            placeholder="Tulis pertanyaan…"
            aria-label="Pertanyaan untuk Asisten AI"
            className="max-h-32 min-h-9 flex-1 resize-none bg-transparent py-2 text-sm outline-none placeholder:text-muted"
          />
          <button type="submit" disabled={busy || !question.trim() || !!disabled} className="inline-flex h-9 shrink-0 items-center rounded-full bg-primary px-4 text-[13px] font-medium text-primary-foreground disabled:opacity-40">
            Tanya
          </button>
        </div>
        <p className="px-2 text-[11px] text-muted">
          {left !== null ? `Sisa ${left} dari ${q!.limitToday} pertanyaan hari ini · ` : ''}Pertanyaan dan jawaban dicatat dan bisa dilihat Admin. Periksa kembali angka penting di halaman sumbernya.
        </p>
      </form>
    </div>
  );
}
