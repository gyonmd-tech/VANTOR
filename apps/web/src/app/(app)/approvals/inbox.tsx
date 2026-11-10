'use client';

import clsx from 'clsx';
import { P, type ApprovalRequestDto, type ApprovalStatus } from '@vantor/contracts';
import { usePathname, useSearchParams } from 'next/navigation';
import { useId, useState } from 'react';
import { Alert, Badge, Button, Card } from '@/components/ui';
import { Notice, PageHeader, Pager, Tabs, Textarea } from '@/components/kit';
import { useCan, useHydrated, useMe } from '@/features/auth/use-me';
import { useAction, useApprovals, useApprovalCount } from '@/features/admin/api';
import { api, ApiError } from '@/lib/api';
import { formatDateTime, formatRupiah, timeAgo } from '@/lib/format';

type Box = 'mine' | 'requested' | 'all';

const STATUS: Record<ApprovalStatus, { label: string; tone: 'neutral' | 'success' | 'warning' }> = {
  PENDING: { label: 'Menunggu', tone: 'warning' },
  APPROVED: { label: 'Disetujui', tone: 'success' },
  AUTO_APPROVED: { label: 'Otomatis disetujui', tone: 'success' },
  REJECTED: { label: 'Ditolak', tone: 'neutral' },
  CANCELLED: { label: 'Ditarik', tone: 'neutral' },
};

/**
 * A9: approval inbox, built phone-first (cards, big buttons, no horizontal scroll at 375 px) so
 * approvers can decide from a link on their phone (owner answer #3, docs/modules/core.md §11).
 */
export function Inbox() {
  const params = useSearchParams();
  const pathname = usePathname();
  const box = (['mine', 'requested', 'all'].includes(params.get('box') ?? '') ? params.get('box') : 'mine') as Box;
  const [page, setPage] = useState(1);
  const canSeeAll = useCan(P.approvalRule.manage);
  const count = useApprovalCount();
  // The count comes from the client cache: render it only after hydration (server has none).
  const hydrated = useHydrated();
  const { data, isLoading, error } = useApprovals({ box, page, pageSize: 20 });
  // Shown above the list: after a decision the card leaves "Menunggu saya", so the confirmation
  // must not live inside the card.
  const [flash, setFlash] = useState<string | null>(null);

  const setBox = (b: Box) => {
    setPage(1);
    window.history.replaceState(null, '', `${pathname}?box=${b}`);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Approval" description="Dokumen yang menunggu keputusan Anda dan pengajuan yang Anda kirim." />
      <Tabs<Box>
        value={box}
        onChange={setBox}
        tabs={[
          { key: 'mine', label: 'Menunggu saya', count: hydrated ? count.data?.pending : undefined },
          { key: 'requested', label: 'Pengajuan saya' },
          ...(canSeeAll ? [{ key: 'all' as const, label: 'Semua' }] : []),
        ]}
      />
      {flash ? <Notice>{flash}</Notice> : null}
      {error ? <Alert>{error.message}</Alert> : null}
      {isLoading ? <p className="text-sm text-muted">Memuat…</p> : null}
      {data && data.data.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted">
          {box === 'mine' ? 'Tidak ada yang menunggu keputusan Anda. ✅' : 'Belum ada pengajuan.'}
        </Card>
      ) : null}
      <ul className="space-y-3">
        {data?.data.map((r) => (
          <li key={r.id}>
            <RequestCard request={r} box={box} onDecided={setFlash} />
          </li>
        ))}
      </ul>
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
    </div>
  );
}

function RequestCard({ request: r, box, onDecided }: { request: ApprovalRequestDto; box: Box; onDecided: (msg: string) => void }) {
  const [open, setOpen] = useState(box === 'mine');
  const status = STATUS[r.status];
  return (
    <Card className={clsx('overflow-hidden', r.canDecide && 'border-primary/50')}>
      <button type="button" className="w-full p-4 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-muted">
              {r.docTypeLabel} · {timeAgo(r.createdAt)}
            </p>
            <p className="truncate font-semibold">{r.summary.title}</p>
            <p className="truncate font-mono text-xs text-muted">{r.docNo}</p>
          </div>
          <div className="shrink-0 text-right">
            {r.amount ? <p className="tabular font-semibold">{formatRupiah(r.amount)}</p> : null}
            <Badge tone={status.tone}>{status.label}</Badge>
          </div>
        </div>
        <StepBar request={r} />
      </button>
      {open ? <Details request={r} onDecided={onDecided} /> : null}
    </Card>
  );
}

/** Compact progress: one segment per approval level. */
function StepBar({ request: r }: { request: ApprovalRequestDto }) {
  if (r.steps.length === 0) return null;
  return (
    <div className="mt-3 flex gap-1" aria-label="Langkah persetujuan">
      {r.steps.map((s) => (
        <div key={s.level} className="min-w-0 flex-1">
          <div
            className={clsx(
              'h-1.5 rounded-full',
              s.status === 'APPROVED' && 'bg-success',
              s.status === 'REJECTED' && 'bg-danger',
              s.status === 'PENDING' && 'bg-warning',
              (s.status === 'WAITING' || s.status === 'SKIPPED') && 'bg-border',
            )}
          />
          <p className="mt-1 truncate text-[11px] text-muted">
            L{s.level} {s.approverRole.name}
          </p>
        </div>
      ))}
    </div>
  );
}

function Details({ request: r, onDecided }: { request: ApprovalRequestDto; onDecided: (msg: string) => void }) {
  const uid = useId();
  const [note, setNote] = useState('');
  const [result, setResult] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const decide = useAction(
    (decision: 'APPROVE' | 'REJECT') => api<ApprovalRequestDto>(`/approvals/${r.id}/decide`, { method: 'POST', body: { decision, note: note || undefined } }),
    [['approvals']],
  );
  const cancel = useAction(() => api(`/approvals/${r.id}/cancel`, { method: 'POST' }), [['approvals']]);

  async function act(decision: 'APPROVE' | 'REJECT') {
    if (decision === 'REJECT' && !note.trim()) return setResult({ tone: 'danger', text: 'Tulis alasan penolakan di catatan.' });
    setResult(null);
    try {
      const after = await decide.mutateAsync(decision);
      const text =
        decision === 'APPROVE'
          ? after.status === 'APPROVED'
            ? `${r.docNo} disetujui. Dokumen selesai diproses.`
            : `${r.docNo} disetujui. Lanjut ke level ${after.currentLevel}.`
          : `${r.docNo} ditolak.`;
      setResult({ tone: 'success', text });
      onDecided(text);
    } catch (err) {
      setResult({ tone: 'danger', text: err instanceof ApiError ? err.message : 'Gagal menyimpan keputusan.' });
    }
  }

  return (
    <div className="space-y-4 border-t border-border bg-background/50 p-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted">Pengaju</dt>
        <dd>{r.requester.fullName}</dd>
        <dt className="text-muted">Cabang</dt>
        <dd>{r.branch ? `${r.branch.code} — ${r.branch.name}` : 'Pusat'}</dd>
        <dt className="text-muted">Diajukan</dt>
        <dd>{formatDateTime(r.createdAt)}</dd>
        {r.summary.lines?.map((l) => (
          <div key={l.label} className="contents">
            <dt className="text-muted">{l.label}</dt>
            <dd>{l.value}</dd>
          </div>
        ))}
      </dl>

      <ol className="space-y-1.5 text-sm">
        {r.steps.map((s) => (
          <li key={s.level} className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-medium">
              Level {s.level} · {s.approverRole.name}
            </span>
            <span className="text-muted">
              {s.status === 'APPROVED' && `disetujui ${s.decidedBy} · ${formatDateTime(s.decidedAt)}`}
              {s.status === 'REJECTED' && `ditolak ${s.decidedBy} · ${formatDateTime(s.decidedAt)}`}
              {s.status === 'PENDING' && 'menunggu'}
              {s.status === 'WAITING' && 'antre'}
              {s.status === 'SKIPPED' && 'dilewati'}
            </span>
            {s.note ? <span className="w-full text-xs italic text-muted">“{s.note}”</span> : null}
          </li>
        ))}
      </ol>

      {result ? <Notice tone={result.tone}>{result.text}</Notice> : null}

      {r.canDecide ? (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label htmlFor={`${uid}-note`} className="text-sm font-medium">
              Catatan <span className="font-normal text-muted">(wajib jika menolak)</span>
            </label>
            <Textarea id={`${uid}-note`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </div>
          {/* Big touch targets for phones; stacked on narrow screens. */}
          <div className="grid gap-2 sm:grid-cols-2">
            <Button className="h-11" onClick={() => act('APPROVE')} disabled={decide.isPending}>
              Setujui
            </Button>
            <Button className="h-11 text-danger" variant="secondary" onClick={() => act('REJECT')} disabled={decide.isPending}>
              Tolak
            </Button>
          </div>
        </div>
      ) : null}

      {r.status === 'PENDING' && !r.canDecide && r.steps.length > 0 ? <CancelOwn request={r} onCancel={cancel.mutateAsync} /> : null}
    </div>
  );
}

function CancelOwn({ request: r, onCancel }: { request: ApprovalRequestDto; onCancel: () => Promise<unknown> }) {
  const [error, setError] = useState<string | null>(null);
  const isMineAsRequester = useIsRequester(r);
  if (!isMineAsRequester) return null;
  return (
    <div className="space-y-2">
      {error ? <Alert>{error}</Alert> : null}
      <Button
        variant="ghost"
        className="px-0 text-danger"
        onClick={async () => {
          if (!window.confirm('Tarik pengajuan ini?')) return;
          try {
            await onCancel();
          } catch (err) {
            setError(err instanceof ApiError ? err.message : 'Gagal menarik pengajuan.');
          }
        }}
      >
        Tarik pengajuan
      </Button>
    </div>
  );
}

function useIsRequester(r: ApprovalRequestDto) {
  const me = useMe();
  return me.data?.id === r.requester.id;
}
