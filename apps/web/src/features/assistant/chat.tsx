'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ASK_MAX_CHARS, type AssistantErrorCode, type AssistantMessageDto, type AssistantSource, type AssistantTable, type WorkspaceId } from '@vantor/contracts';
import { AiMark } from '@/components/brand';
import { IconArrowUp, IconArrowUpRight, IconCheck, IconCopy, IconThumbDown, IconThumbUp } from '@/components/icons';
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

/** Words that make an example question belong to a workspace (examples come from the asker's tools). */
const TOPIC: Partial<Record<WorkspaceId, RegExp>> = {
  gudang: /stok|minimum|gudang/i,
  purchasing: /stok|minimum|dokumen/i,
  penjualan: /penjualan|piutang|dokumen/i,
  distribusi: /pengiriman|trip|dokumen/i,
  toko: /toko|omzet|stok/i,
  kasir: /stok|toko/i,
  keuangan: /piutang|jatuh tempo|penjualan/i,
  analitik: /penjualan|omzet|toko|piutang/i,
};

/** The asker's examples, those of the current workspace first (U5). */
export function examplesFor(examples: string[], workspace: WorkspaceId | null | undefined): string[] {
  const re = workspace ? TOPIC[workspace] : undefined;
  if (!re) return examples;
  return [...examples.filter((e) => re.test(e)), ...examples.filter((e) => !re.test(e))];
}

/** **bold** inside a line. */
function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>));
}

/** The model's text: paragraphs and "- " / "1. " lists; nothing else is interpreted (no HTML). */
function AnswerText({ text }: { text: string }) {
  const blocks = text.trim().split(/\n{2,}/);
  return (
    <div className="space-y-2 text-sm leading-[22px]">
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

const numeric = (v: unknown) => typeof v === 'number' || /^(Rp |-?\d[\d.,]*\s*(%|PCS|hari)?$)/.test(String(v ?? ''));
const code = (v: unknown) => /^[A-Z]{2,4}[-/][A-Z0-9/-]{3,}$/.test(String(v ?? ''));

function AnswerTable({ table }: { table: AssistantTable }) {
  return (
    <div className="overflow-hidden rounded-card bg-background">
      <div className="px-4 py-2.5 text-[13px] font-semibold">{table.title}</div>
      {table.rows.length === 0 ? (
        <p className="px-4 pb-3 text-xs text-muted">Tidak ada baris.</p>
      ) : (
        <div className="max-h-80 overflow-auto pb-1.5">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-xs text-muted">
                {table.columns.map((c, j) => (
                  <th key={c} className={clsx('px-4 py-1.5 font-medium whitespace-nowrap', j > 0 && numeric(table.rows[0]?.[j]) && 'text-right')}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i} className={i % 2 === 0 ? 'bg-surface/60' : ''}>
                  {r.map((v, j) => (
                    <td key={j} className={clsx('px-4 py-2 whitespace-nowrap', numeric(v) && j > 0 ? 'text-right tabular-nums' : '', code(v) && 'font-mono text-xs')}>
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

function SourceChip({ s }: { s: AssistantSource }) {
  const label = `${s.label}${s.dataAt ? ` · data per ${formatDateTime(s.dataAt)}` : ''}`;
  const cls = 'inline-flex max-w-full items-center gap-1.5 rounded-full bg-ai-soft px-3 py-1.5 text-xs font-medium text-ai-ink';
  return s.path ? (
    <Link href={s.path} className={clsx(cls, 'hover:brightness-95')}>
      <span className="truncate">{label}</span>
      <IconArrowUpRight size={13} />
    </Link>
  ) : (
    <span className={cls}>
      <span className="truncate">{label}</span>
    </span>
  );
}

function Actions({ m }: { m: AssistantMessageDto }) {
  const fb = useFeedback();
  const [value, setValue] = useState(m.feedback);
  const [copied, setCopied] = useState(false);
  const set = (v: 'up' | 'down') => {
    const next = value === v ? null : v;
    setValue(next);
    fb.mutate({ id: m.id, value: next }, { onError: () => setValue(m.feedback) });
  };
  const copy = () => {
    const tables = m.tables.map((t) => [t.title, t.columns.join('\t'), ...t.rows.map((r) => r.map((v) => v ?? '').join('\t'))].join('\n'));
    void navigator.clipboard?.writeText([m.text, ...tables].join('\n\n')).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  const btn = (label: string, onClick: () => void, pressed: boolean | undefined, icon: ReactNode) => (
    <button type="button" onClick={onClick} aria-label={label} aria-pressed={pressed} title={label} className={clsx('inline-flex h-8 w-8 items-center justify-center rounded-full', pressed ? 'bg-primary text-primary-foreground' : 'text-muted hover:bg-background hover:text-foreground')}>
      {icon}
    </button>
  );
  return (
    <span className="ml-auto flex items-center gap-0.5">
      {btn('Jawaban membantu', () => set('up'), value === 'up', <IconThumbUp size={16} />)}
      {btn('Jawaban kurang tepat', () => set('down'), value === 'down', <IconThumbDown size={16} />)}
      {btn(copied ? 'Tersalin' : 'Salin jawaban', copy, undefined, copied ? <IconCheck size={16} /> : <IconCopy size={16} />)}
    </span>
  );
}

type Trace = { steps: string[]; ms: number };
/** Elapsed time of an answer (event handler only; never during render). */
const clockMs = () => performance.now();

function Bubble({ m, trace }: { m: AssistantMessageDto; trace?: Trace }) {
  if (m.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-[20px] rounded-br-md bg-primary px-4 py-2.5 text-sm whitespace-pre-wrap text-primary-foreground">{m.text}</div>
      </div>
    );
  }
  return (
    <div className="flex gap-3" data-testid="assistant-answer">
      <AiMark size={28} className="mt-0.5" />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {trace && trace.steps.length ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            {trace.steps.map((s) => (
              <span key={s} className="inline-flex items-center gap-1">
                <IconCheck size={13} className="text-success-dot" />
                {s.replace(/…$/, '')}
              </span>
            ))}
            <span>· {(trace.ms / 1000).toFixed(1).replace('.', ',')} dtk</span>
          </div>
        ) : null}
        <AnswerText text={m.text} />
        {m.tables.map((t, i) => (
          <AnswerTable key={i} table={t} />
        ))}
        <div className="flex flex-wrap items-center gap-2">
          {m.sources.map((s, i) => (
            <SourceChip key={i} s={s} />
          ))}
          <Actions m={m} />
        </div>
      </div>
    </div>
  );
}

function Thinking({ step }: { step: string | null }) {
  return (
    <div className="flex items-center gap-3 text-sm text-muted" role="status" aria-live="polite">
      <AiMark size={28} className="animate-pulse motion-reduce:animate-none" />
      {step ?? 'Memahami pertanyaan…'}
    </div>
  );
}

function ErrorBox({ code, message }: { code: AssistantErrorCode | null; message: string }) {
  return (
    <div role="alert" className="rounded-card bg-warning-soft px-4 py-3 text-sm text-warning">
      {code ? <div className="font-semibold">{ERROR_TITLE[code]}</div> : null}
      <div>{message}</div>
    </div>
  );
}

/**
 * The conversation with the Asisten AI (spec v0.10.2 U7/U8): one component for the panel and
 * the /assistant page. `conversationId` null = a new conversation.
 */
export function AssistantChat({
  conversationId,
  onConversation,
  workspace,
  compact,
  autoFocus,
}: {
  conversationId: string | null;
  onConversation: (id: string) => void;
  workspace?: WorkspaceId | null;
  compact?: boolean;
  autoFocus?: boolean;
}) {
  const qc = useQueryClient();
  const quota = useAssistantQuota();
  const conv = useConversation(conversationId);
  const [messages, setMessages] = useState<AssistantMessageDto[]>([]);
  const [traces, setTraces] = useState<Record<string, Trace>>({});
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<{ code: AssistantErrorCode | null; message: string } | null>(null);
  const streaming = useRef(false);
  const ownId = useRef<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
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

  // The textarea grows with its text (up to ~5 lines).
  useEffect(() => {
    const t = inputRef.current;
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = `${Math.min(t.scrollHeight, 132)}px`;
  }, [question]);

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
    const t0 = clockMs();
    const steps: string[] = [];
    try {
      await askStream(
        { question: q, conversationId: conversationId ?? undefined },
        (e) => {
          if (e.type === 'conversation') {
            ownId.current = e.id;
            if (e.id !== conversationId) onConversation(e.id);
          } else if (e.type === 'step') {
            steps.push(e.label);
            setStep(e.label);
          } else if (e.type === 'answer') {
            setTraces((t) => ({ ...t, [e.message.id]: { steps: [...new Set(steps)], ms: clockMs() - t0 } }));
            setMessages((m) => [...m, e.message]);
          } else setError({ code: e.code, message: e.message });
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
  const disabled = !!q && !q.enabled;
  const examples = useMemo(() => examplesFor(q?.examples ?? [], workspace), [q?.examples, workspace]);
  const asked = new Set(messages.filter((m) => m.role === 'user').map((m) => m.text));
  const followUps = messages.length && !busy ? examples.filter((e) => !asked.has(e)).slice(0, 3) : [];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className={clsx('scrollbar-hover min-h-0 flex-1 overflow-y-auto', compact ? 'px-5' : 'px-6')} aria-live="polite">
        <div className={clsx('mx-auto flex w-full flex-col gap-6 py-2', !compact && 'max-w-[780px]')}>
          {messages.length === 0 && !busy ? (
            <div className="rounded-tile bg-background p-4">
              <p className="text-[13px] leading-[19px] text-muted">Tanyakan data yang boleh Anda lihat — penjualan, stok, piutang, status dokumen. Asisten hanya membaca; ia tidak bisa mengubah data.</p>
              {examples.length ? (
                <div className="mt-3 flex flex-col gap-1.5">
                  {examples.slice(0, 4).map((ex) => (
                    <button key={ex} type="button" disabled={busy || disabled} onClick={() => void ask(ex)} className="rounded-xl bg-surface px-3 py-2.5 text-left text-[13px] hover:bg-surface-2 disabled:opacity-50">
                      {ex}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          {conversationId && conv.isLoading && messages.length === 0 ? <p className="text-sm text-muted">Memuat percakapan…</p> : null}
          {messages.map((m) => (
            <Bubble key={m.id} m={m} trace={traces[m.id]} />
          ))}
          {busy ? <Thinking step={step} /> : null}
          {error ? <ErrorBox code={error.code} message={error.message} /> : null}
          {disabled && !error ? <ErrorBox code="DISABLED" message="Admin perlu mengaktifkan dan menyambungkan layanan AI di Administrasi › Asisten AI." /> : null}
          <div ref={endRef} />
        </div>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
        className={clsx('mx-auto flex w-full shrink-0 flex-col gap-2 pt-3', compact ? 'px-4' : 'max-w-[828px] px-6')}
      >
        {followUps.length ? (
          <div className="flex flex-wrap gap-1.5">
            {followUps.map((f) => (
              <button key={f} type="button" onClick={() => void ask(f)} className="rounded-full bg-background px-3.5 py-1.5 text-[13px] hover:bg-surface-2">
                {f}
              </button>
            ))}
          </div>
        ) : null}
        <div className="flex items-end gap-2 rounded-[26px] bg-background py-1.5 pr-1.5 pl-5 transition-shadow focus-within:ring-2 focus-within:ring-ai/25">
          <label htmlFor="ask-ai-input" className="sr-only">
            Pertanyaan untuk Asisten AI
          </label>
          <textarea
            id="ask-ai-input"
            ref={inputRef}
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
            disabled={disabled}
            placeholder={compact ? 'Tanya sesuatu' : 'Tanya soal penjualan, stok, piutang, atau nomor dokumen'}
            aria-label="Pertanyaan untuk Asisten AI"
            className="min-h-10 flex-1 resize-none self-center bg-transparent py-2.5 text-[15px] leading-5 outline-none placeholder:text-muted focus-visible:outline-none"
          />
          <button type="submit" aria-label="Kirim pertanyaan" disabled={busy || !question.trim() || disabled} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ai text-ai-foreground disabled:opacity-35">
            <IconArrowUp size={18} />
          </button>
        </div>
        <p className="pb-1 text-center text-[11px] text-muted">
          {left !== null ? `Sisa ${left} dari ${q!.limitToday} pertanyaan hari ini · ` : ''}Dicatat dan bisa dilihat Admin. Periksa angka penting di halaman sumbernya.
        </p>
      </form>
    </div>
  );
}
