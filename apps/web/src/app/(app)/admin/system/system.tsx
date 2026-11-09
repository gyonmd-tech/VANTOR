'use client';

import { P } from '@vantor/contracts';
import { useState } from 'react';
import { Alert, Badge, Button } from '@/components/ui';
import { DataTable, Notice, PageHeader, Pager, Tabs } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { keys, useAction, useEvents, useOverview, useSessions } from '@/features/admin/api';
import { api, ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

type Tab = 'FAILED' | 'PENDING' | 'PROCESSED' | 'sessions';

/** A10: event queue (with retry) and active sessions (with revoke). */
export function SystemPage() {
  const [tab, setTab] = useState<Tab>('FAILED');
  const overview = useOverview();
  return (
    <>
      <PageHeader title="Analitik sistem" description="Antrean event antar modul dan sesi login aktif." />
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'FAILED', label: 'Event gagal', count: overview.data?.outbox.failed },
          { key: 'PENDING', label: 'Menunggu', count: overview.data?.outbox.pending },
          { key: 'PROCESSED', label: 'Selesai' },
          { key: 'sessions', label: 'Sesi aktif', count: overview.data?.users.activeSessions },
        ]}
      />
      {tab === 'sessions' ? <Sessions /> : <Events key={tab} status={tab} />}
    </>
  );
}

function Events({ status }: { status: 'FAILED' | 'PENDING' | 'PROCESSED' }) {
  const canManage = useCan(P.system.manage);
  const [page, setPage] = useState(1);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const { data, isLoading, error } = useEvents({ status, page });
  const retry = useAction((id: string) => api(`/system/events/${id}/retry`, { method: 'POST' }), [['system']]);
  return (
    <div className="space-y-3">
      {status === 'FAILED' ? (
        <p className="text-sm text-muted">Event gagal setelah 5 kali percobaan. Perbaiki penyebabnya, lalu ulangi. Tutup periode terblokir selama masih ada event gagal.</p>
      ) : null}
      {error ? <Alert>{error.message}</Alert> : null}
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      <DataTable
        rows={data?.data}
        loading={isLoading}
        rowKey={(e) => e.id}
        empty={status === 'FAILED' ? 'Tidak ada event gagal. 👍' : 'Tidak ada event.'}
        columns={[
          { key: 'type', header: 'Event', render: (e) => <span className="font-mono text-xs">{e.type}</span> },
          { key: 'agg', header: 'Objek', render: (e) => <span className="text-xs">{e.aggregateType} <span className="font-mono text-muted">{e.aggregateId.slice(0, 8)}…</span></span> },
          { key: 'at', header: 'Terjadi', className: 'whitespace-nowrap', render: (e) => <span className="text-xs">{formatDateTime(e.occurredAt)}</span> },
          { key: 'att', header: 'Percobaan', className: 'text-right tabular', render: (e) => e.attempts },
          {
            key: 'err',
            header: status === 'PROCESSED' ? 'Selesai' : 'Galat terakhir',
            render: (e) =>
              status === 'PROCESSED' ? <span className="text-xs">{formatDateTime(e.processedAt)}</span> : <span className="line-clamp-2 text-xs text-danger">{e.lastError ?? '—'}</span>,
          },
          ...(status === 'FAILED' && canManage
            ? [
                {
                  key: 'retry',
                  header: '',
                  render: (e: { id: string }) => (
                    <Button
                      variant="secondary"
                      disabled={retry.isPending}
                      onClick={async () => {
                        setMessage(null);
                        try {
                          await retry.mutateAsync(e.id);
                          setMessage({ tone: 'success', text: 'Event dimasukkan kembali ke antrean.' });
                        } catch (err) {
                          setMessage({ tone: 'danger', text: err instanceof ApiError ? err.message : 'Gagal mengulang.' });
                        }
                      }}
                    >
                      Ulangi
                    </Button>
                  ),
                },
              ]
            : []),
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
    </div>
  );
}

function Sessions() {
  const canManage = useCan(P.system.manage);
  const { data, isLoading, error } = useSessions();
  const [message, setMessage] = useState<string | null>(null);
  const revoke = useAction((id: string) => api(`/system/sessions/${id}`, { method: 'DELETE' }), [keys.sessions, keys.overview]);
  return (
    <div className="space-y-3">
      {error ? <Alert>{error.message}</Alert> : null}
      {message ? <Alert>{message}</Alert> : null}
      <DataTable
        rows={data}
        loading={isLoading}
        rowKey={(s) => s.id}
        columns={[
          {
            key: 'user',
            header: 'Pengguna',
            render: (s) => (
              <div>
                <span className="font-medium">{s.user.fullName}</span> {s.isCurrent ? <Badge tone="success">Sesi ini</Badge> : null}
                <p className="font-mono text-xs text-muted">{s.user.username}</p>
              </div>
            ),
          },
          { key: 'ip', header: 'IP', render: (s) => <span className="font-mono text-xs">{s.ip ?? '—'}</span> },
          { key: 'ua', header: 'Perangkat', render: (s) => <span className="line-clamp-1 max-w-64 text-xs text-muted">{s.userAgent ?? '—'}</span> },
          { key: 'from', header: 'Masuk', className: 'whitespace-nowrap', render: (s) => <span className="text-xs">{formatDateTime(s.createdAt)}</span> },
          { key: 'to', header: 'Berakhir', className: 'whitespace-nowrap', render: (s) => <span className="text-xs">{formatDateTime(s.expiresAt)}</span> },
          ...(canManage
            ? [
                {
                  key: 'act',
                  header: '',
                  render: (s: { id: string; isCurrent: boolean; user: { fullName: string } }) =>
                    s.isCurrent ? null : (
                      <Button
                        variant="ghost"
                        className="text-danger"
                        onClick={async () => {
                          if (!window.confirm(`Keluarkan ${s.user.fullName} dari perangkat ini?`)) return;
                          setMessage(null);
                          try {
                            await revoke.mutateAsync(s.id);
                          } catch (err) {
                            setMessage(err instanceof ApiError ? err.message : 'Gagal mencabut sesi.');
                          }
                        }}
                      >
                        Cabut
                      </Button>
                    ),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}
