'use client';

import { RETURN_REASONS, type ReturnSummaryDto } from '@vantor/contracts';
import { useState } from 'react';
import { Alert } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DataTable, Modal, PageHeader, Pager } from '@/components/kit';
import { useReturn, useReturns } from '@/features/purchasing/api';
import { PurStatus, statusOptions } from '@/features/purchasing/ui';
import { formatDateTime, formatQty, formatRupiah } from '@/lib/format';

/** Purchase returns (spec m3 C8). New returns start from a goods receipt. */
export default function ReturnsPage() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const { data, isLoading, error } = useReturns({ status: status || undefined, page });
  return (
    <>
      <PageHeader title="Retur pembelian" description="Barang dikembalikan ke supplier (biasanya dari rak karantina). Retur dibuat dari halaman penerimaan barang, dan mengurangi qty yang bisa ditagih." />
      <div className="flex flex-wrap gap-2">
        <Dropdown label="Status" variant="filter" prefix="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={statusOptions('return')} />
      </div>
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<ReturnSummaryDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty="Belum ada retur."
        columns={[
          { key: 'no', header: 'Nomor', render: (r) => <button type="button" onClick={() => setOpenId(r.id)} className="font-mono text-xs font-medium text-primary hover:underline">{r.docNo}</button> },
          { key: 'sup', header: 'Supplier', render: (r) => <span><span className="font-mono text-xs text-muted">{r.supplier.code}</span> {r.supplier.name}</span> },
          { key: 'reason', header: 'Alasan', render: (r) => RETURN_REASONS[r.reason] },
          { key: 'value', header: 'Nilai', className: 'tabular text-right', render: (r) => formatRupiah(r.value) },
          { key: 'status', header: 'Status', render: (r) => <PurStatus kind="return" status={r.status} /> },
          { key: 'at', header: 'Dibuat', render: (r) => <span className="whitespace-nowrap text-xs text-muted">{formatDateTime(r.createdAt)} · {r.createdBy}</span> },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={!!openId} onClose={() => setOpenId(null)} title="Detail retur" wide>
        {openId ? <ReturnDetail id={openId} /> : null}
      </Modal>
    </>
  );
}

function ReturnDetail({ id }: { id: string }) {
  const { data: r, isLoading, error } = useReturn(id);
  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !r) return <Alert>{error?.message ?? 'Tidak ditemukan'}</Alert>;
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono font-medium">{r.docNo}</span>
        <PurStatus kind="return" status={r.status} />
        <span className="text-muted">
          {r.supplier.code} · {r.warehouse.code} · {RETURN_REASONS[r.reason]}
        </span>
      </div>
      {r.notes ? <p className="text-muted">{r.notes}</p> : null}
      <ul className="divide-y divide-border rounded-card border border-border">
        {r.lines.map((l) => (
          <li key={l.lineNo} className="flex flex-wrap items-center gap-2 px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="font-mono text-xs text-muted">{l.product.code}</span> {l.product.name}
              <span className="block text-xs text-muted">
                {l.location.code}
                {l.batchNo ? ` · ${l.batchNo}` : ''}
              </span>
            </span>
            <span className="tabular">
              {formatQty(l.qty)} {l.uomCode}
            </span>
            <span className="w-32 text-right tabular">{formatRupiah(l.amount)}</span>
          </li>
        ))}
      </ul>
      <p className="text-right font-medium">Nilai {formatRupiah(r.value)}</p>
    </div>
  );
}
