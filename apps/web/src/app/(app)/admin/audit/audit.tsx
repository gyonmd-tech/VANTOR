'use client';

import { useState } from 'react';
import type { AuditLogDto } from '@vantor/contracts';
import { Alert, Badge, Input, Select } from '@/components/ui';
import { DataTable, Modal, PageHeader, Pager } from '@/components/kit';
import { useAudit } from '@/features/admin/api';
import { formatDateTime } from '@/lib/format';

const ACTIONS = ['CREATE', 'UPDATE', 'DELETE', 'APPROVE', 'REJECT', 'CANCEL', 'AUTH_LOGIN', 'AUTH_LOGIN_FAILED', 'RESET_PASSWORD', 'CHANGE_PASSWORD', 'RETRY_EVENT', 'REVOKE_SESSION', 'SUBMIT_TEST'];
const ENTITIES = ['core.product', 'core.user', 'core.role', 'core.branch', 'core.warehouse', 'core.location', 'core.setting', 'core.document_format', 'core.approval_rule', 'core.approval_request', 'core.outbox_event', 'core.session'];

/** Who did what, when (docs/foundation/08 §6). Read-only by design. */
export function AuditLog() {
  const [filter, setFilter] = useState({ entity: '', action: '', from: '', to: '' });
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<AuditLogDto | null>(null);
  const q = { ...Object.fromEntries(Object.entries(filter).filter(([, v]) => v)), page };
  const { data, isLoading, error } = useAudit(q);
  const set = (k: keyof typeof filter, v: string) => {
    setFilter({ ...filter, [k]: v });
    setPage(1);
  };
  return (
    <>
      <PageHeader title="Audit log" description="Catatan permanen setiap perubahan penting. Tidak bisa diubah atau dihapus dari aplikasi." />
      <div className="flex flex-wrap gap-2">
        <Select aria-label="Objek" className="w-48" value={filter.entity} onChange={(e) => set('entity', e.target.value)}>
          <option value="">Semua objek</option>
          {ENTITIES.map((x) => (
            <option key={x} value={x}>
              {x.replace('core.', '')}
            </option>
          ))}
        </Select>
        <Select aria-label="Aksi" className="w-48" value={filter.action} onChange={(e) => set('action', e.target.value)}>
          <option value="">Semua aksi</option>
          {ACTIONS.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </Select>
        <Input aria-label="Dari tanggal" type="date" className="w-40" value={filter.from} onChange={(e) => set('from', e.target.value)} />
        <Input aria-label="Sampai tanggal" type="date" className="w-40" value={filter.to} onChange={(e) => set('to', e.target.value)} />
      </div>
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => r.id}
        columns={[
          { key: 'at', header: 'Waktu', className: 'whitespace-nowrap', render: (r) => <span className="text-xs">{formatDateTime(r.at)}</span> },
          { key: 'actor', header: 'Oleh', render: (r) => r.actor?.fullName ?? <span className="text-muted">sistem</span> },
          { key: 'action', header: 'Aksi', render: (r) => <Badge tone={r.action.includes('FAILED') || r.action === 'REJECT' ? 'warning' : 'neutral'}>{r.action}</Badge> },
          { key: 'entity', header: 'Objek', render: (r) => <span className="font-mono text-xs">{r.entity.replace('core.', '')}</span> },
          { key: 'ip', header: 'IP', render: (r) => <span className="font-mono text-xs text-muted">{r.ip ?? '—'}</span> },
          {
            key: 'detail',
            header: '',
            render: (r) =>
              r.before || r.after ? (
                <button type="button" className="text-xs text-primary hover:underline" onClick={() => setDetail(r)}>
                  Detail
                </button>
              ) : null,
          },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? `${detail.action} · ${detail.entity}` : ''} wide>
        {detail ? (
          <div className="grid gap-3 md:grid-cols-2">
            {(['before', 'after'] as const).map((k) => (
              <div key={k}>
                <p className="mb-1 text-xs font-semibold uppercase text-muted">{k === 'before' ? 'Sebelum' : 'Sesudah'}</p>
                <pre className="max-h-96 overflow-auto rounded-md bg-background p-3 text-xs">{detail[k] ? JSON.stringify(detail[k], null, 2) : '—'}</pre>
              </div>
            ))}
          </div>
        ) : null}
      </Modal>
    </>
  );
}
