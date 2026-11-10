'use client';

import { P, type PeriodDto } from '@vantor/contracts';
import Link from 'next/link';
import { useId, useState } from 'react';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { todayJakarta } from '@/components/date-picker';
import { DataTable, Modal, Notice, PageHeader, Panel } from '@/components/kit';
import { IconCheck } from '@/components/icons';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { accKeys, useChecklist, usePeriods } from '@/features/accounting/api';
import { DocStatus } from '@/features/accounting/ui';
import { api, ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

/** Fiscal periods: close checklist, close & reopen (ADR-018, spec C9). */
export function Periods() {
  const today = todayJakarta();
  const [sel, setSel] = useState({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) });
  const [reopening, setReopening] = useState<PeriodDto | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const canManage = useCan(P.period.manage);
  const periods = usePeriods();
  const ck = useChecklist(sel);
  const close = useAction(() => api<PeriodDto>('/accounting/periods/close', { method: 'POST', body: sel }), [accKeys.all]);
  const c = ck.data;
  return (
    <>
      <PageHeader title="Periode akuntansi" description="Periode bulanan. Setelah ditutup, dokumen bertanggal di periode itu ditolak; kejadian yang terlambat dicatat di periode terbuka berikutnya dan muncul di daftar Dialihkan." />
      {message ? <Notice>{message}</Notice> : null}
      {err ? <Alert>{err}</Alert> : null}
      <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <DataTable<PeriodDto>
          rows={periods.data}
          loading={periods.isLoading}
          rowKey={(r) => r.id}
          empty="Belum ada periode — periode dibuat otomatis saat jurnal pertama masuk."
          columns={[
            { key: 'p', header: 'Periode', render: (r) => <button type="button" className={`font-medium hover:underline ${r.year === sel.year && r.month === sel.month ? 'text-primary' : ''}`} onClick={() => setSel({ year: r.year, month: r.month })}>{r.label}</button> },
            { key: 'n', header: 'Jurnal', className: 'text-right tabular', render: (r) => r.journalCount },
            { key: 'r', header: 'Dialihkan', className: 'text-right tabular', render: (r) => (r.redirectedCount ? <Link href="/accounting/journals?redirected=1" className="text-warning hover:underline">{r.redirectedCount}</Link> : 0) },
            { key: 's', header: 'Status', render: (r) => (r.status === 'CLOSED' ? <DocStatus status="CLOSED" /> : <Badge tone="info">Terbuka</Badge>) },
            { key: 'c', header: 'Ditutup', render: (r) => (r.closedAt ? <span className="text-xs">{formatDateTime(r.closedAt)}<span className="block text-muted">{r.closedBy}</span></span> : null) },
            ...(canManage ? [{ key: 'a', header: '', render: (r: PeriodDto) => (r.status === 'CLOSED' ? <Button variant="ghost" size="sm" onClick={() => setReopening(r)}>Buka ulang</Button> : null) }] : []),
          ]}
        />
        <Panel title={`Checklist tutup buku`} subtitle={c?.period.label ?? '…'}>
          {ck.error ? <Alert>{ck.error.message}</Alert> : null}
          {!c ? (
            <p className="text-sm text-muted">Memuat…</p>
          ) : (
            <>
              <ul className="space-y-2" aria-label="Checklist tutup buku">
                {c.items.map((i) => (
                  <li key={i.key} className="flex gap-3 rounded-card bg-surface-2 p-3 text-sm">
                    <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${i.ok ? 'bg-success-soft text-success' : i.blocking ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>{i.ok ? <IconCheck size={12} /> : '!'}</span>
                    <span>
                      <span className="font-medium">{i.label}</span>
                      {!i.blocking ? <span className="ml-1 text-xs text-muted">(info)</span> : null}
                      <span className="block text-xs text-muted">{i.detail}</span>
                    </span>
                  </li>
                ))}
              </ul>
              {c.period.status === 'CLOSED' ? (
                <p className="text-sm text-muted">Periode ini sudah ditutup.</p>
              ) : canManage ? (
                <Button
                  disabled={!c.canClose || close.isPending}
                  onClick={async () => {
                    setErr(null);
                    try {
                      const p = await close.mutateAsync(undefined as never);
                      setMessage(`${p.label} ditutup.`);
                    } catch (e) {
                      setErr(e instanceof ApiError ? e.message : 'Gagal menutup');
                    }
                  }}
                >
                  Tutup {c.period.label}
                </Button>
              ) : null}
            </>
          )}
        </Panel>
      </div>
      <Modal open={!!reopening} onClose={() => setReopening(null)} title={`Buka ulang ${reopening?.label ?? ''}`}>
        {reopening ? <ReopenForm p={reopening} onDone={(msg) => { setReopening(null); setMessage(msg); }} /> : null}
      </Modal>
    </>
  );
}

function ReopenForm({ p, onDone }: { p: PeriodDto; onDone: (msg: string) => void }) {
  const uid = useId();
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const save = useAction(() => api<PeriodDto>('/accounting/periods/reopen', { method: 'POST', body: { year: p.year, month: p.month, reason } }), [accKeys.all]);
  return (
    <div className="space-y-3">
      {err ? <Alert>{err}</Alert> : null}
      <p className="text-sm text-muted">Membuka ulang membuat laporan periode ini bisa berubah lagi. Alasan dicatat di audit log.</p>
      <Field label="Alasan" htmlFor={`${uid}-r`}>
        <Input id={`${uid}-r`} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <Button
        variant="danger"
        disabled={save.isPending || reason.trim().length < 5}
        onClick={async () => {
          setErr(null);
          try {
            const r = await save.mutateAsync(undefined as never);
            onDone(`${r.label} dibuka ulang.`);
          } catch (e) {
            setErr(e instanceof ApiError ? e.message : 'Gagal');
          }
        }}
      >
        Buka ulang
      </Button>
    </div>
  );
}
