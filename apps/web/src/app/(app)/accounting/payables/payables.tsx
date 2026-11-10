'use client';

import { P, type ApItemDto, type ApAgingRowDto } from '@vantor/contracts';
import { useState } from 'react';
import { Alert, Button } from '@/components/ui';
import { Checkbox, DataTable, Modal, Notice, PageHeader, Pager, StatCard, Tabs } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useApAging, useApItems, useApSummary } from '@/features/accounting/api';
import { Amount, BucketBadge, DocStatus, day } from '@/features/accounting/ui';
import { PaymentForm } from '@/features/accounting/payment-form';
import { SupplierSelect } from '@/features/purchasing/ui';
import { formatRupiah } from '@/lib/format';

type Tab = 'ALL' | 'OVERDUE' | 'WEEK' | 'MONTH' | 'LATER' | 'AGING';

/** Accounts payable: due list per bucket, aging per supplier, pay selected invoices (Q2 B). */
export function Payables() {
  const [tab, setTab] = useState<Tab>('ALL');
  const [supplierId, setSupplierId] = useState('');
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<string[]>([]);
  const [paying, setPaying] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const canPay = useCan(P.payment.manage);
  const summary = useApSummary();
  const bucket = tab === 'ALL' || tab === 'AGING' ? undefined : tab;
  const { data, isLoading, error } = useApItems({ supplierId: supplierId || undefined, bucket, page });
  const aging = useApAging();
  const s = summary.data;
  const pickedRows = (data?.data ?? []).filter((r) => picked.includes(r.id));
  const oneSupplier = new Set(pickedRows.map((r) => r.supplier.id)).size === 1;

  return (
    <>
      <PageHeader
        title="Utang & jatuh tempo"
        description="Sisa tagihan supplier yang siap bayar. Pilih tagihan satu supplier lalu ajukan pembayaran — Manajer Keuangan menyetujui sebelum jurnal dibuat."
        actions={
          canPay ? (
            <Button disabled={picked.length > 0 && !oneSupplier} onClick={() => setPaying(true)}>
              {picked.length ? `Bayar ${picked.length} tagihan` : '+ Pembayaran'}
            </Button>
          ) : null
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Lewat jatuh tempo" value={s ? formatRupiah(s.overdue) : '…'} tone={s && Number(s.overdue) > 0 ? 'danger' : undefined} />
        <StatCard label="Jatuh tempo ≤ 7 hari" value={s ? formatRupiah(s.week) : '…'} tone="accent" />
        <StatCard label="8–30 hari" value={s ? formatRupiah(s.month) : '…'} />
        <StatCard label="Total utang" value={s ? formatRupiah(s.total) : '…'} hint={s ? `${s.openCount} dokumen` : undefined} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Tabs<Tab>
          value={tab}
          onChange={(t) => {
            setTab(t);
            setPage(1);
          }}
          tabs={[
            { key: 'ALL', label: 'Semua' },
            { key: 'OVERDUE', label: 'Lewat tempo' },
            { key: 'WEEK', label: '≤ 7 hari' },
            { key: 'MONTH', label: '8–30 hari' },
            { key: 'LATER', label: '> 30 hari' },
            { key: 'AGING', label: 'Umur utang' },
          ]}
        />
        {tab !== 'AGING' ? (
          <SupplierSelect
            variant="filter"
            allowAll
            value={supplierId}
            onChange={(v) => {
              setSupplierId(v);
              setPage(1);
            }}
          />
        ) : null}
      </div>
      {message ? <Notice>{message}</Notice> : null}
      {error ? <Alert>{error.message}</Alert> : null}
      {picked.length > 0 && !oneSupplier ? <Alert>Satu pembayaran hanya untuk satu supplier — pilih tagihan dari supplier yang sama.</Alert> : null}

      {tab === 'AGING' ? (
        <DataTable<ApAgingRowDto>
          rows={aging.data}
          loading={aging.isLoading}
          rowKey={(r) => r.supplier.id}
          empty="Tidak ada utang terbuka."
          columns={[
            { key: 's', header: 'Supplier', render: (r) => <span><span className="font-mono text-xs text-muted">{r.supplier.code}</span> {r.supplier.name}</span> },
            { key: 'c', header: 'Belum jatuh tempo', className: 'text-right', render: (r) => <Amount value={r.current} blankZero /> },
            { key: '1', header: '1–30 hari', className: 'text-right', render: (r) => <Amount value={r.d1_30} blankZero /> },
            { key: '2', header: '31–60', className: 'text-right', render: (r) => <Amount value={r.d31_60} blankZero /> },
            { key: '3', header: '61–90', className: 'text-right', render: (r) => <Amount value={r.d61_90} blankZero /> },
            { key: '4', header: '> 90', className: 'text-right', render: (r) => <Amount value={r.over90} blankZero /> },
            { key: 't', header: 'Total', className: 'text-right', render: (r) => <Amount value={r.total} strong /> },
          ]}
        />
      ) : (
        <>
          <DataTable<ApItemDto>
            rows={data?.data}
            loading={isLoading}
            rowKey={(r) => r.id}
            empty="Tidak ada tagihan di kelompok ini."
            columns={[
              ...(canPay
                ? [
                    {
                      key: 'pick',
                      header: '',
                      render: (r: ApItemDto) => (
                        <Checkbox
                          aria-label={`Pilih ${r.supplierInvoiceNo ?? r.docNo}`}
                          label=""
                          checked={picked.includes(r.id)}
                          onChange={(e) => setPicked((p) => (e.target.checked ? [...p, r.id] : p.filter((x) => x !== r.id)))}
                        />
                      ),
                    },
                  ]
                : []),
              { key: 'sup', header: 'Supplier', render: (r) => <span><span className="font-mono text-xs text-muted">{r.supplier.code}</span> {r.supplier.name}</span> },
              {
                key: 'doc',
                header: 'Tagihan',
                render: (r) => (
                  <span>
                    {r.kind === 'DEBIT_NOTE' ? 'Nota debit' : r.supplierInvoiceNo}
                    <span className="block font-mono text-xs text-muted">{r.docNo}</span>
                  </span>
                ),
              },
              { key: 'due', header: 'Jatuh tempo', render: (r) => <span className={`whitespace-nowrap ${r.bucket === 'OVERDUE' ? 'font-semibold text-danger' : ''}`}>{day(r.dueDate)}</span> },
              { key: 'b', header: '', render: (r) => <BucketBadge bucket={r.bucket} /> },
              { key: 'amt', header: 'Nilai', className: 'text-right', render: (r) => <Amount value={r.amount} /> },
              { key: 'out', header: 'Sisa', className: 'text-right', render: (r) => <Amount value={r.outstanding} strong /> },
              { key: 'st', header: 'Status', render: (r) => <DocStatus status={r.status} /> },
            ]}
          />
          {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
        </>
      )}

      <Modal open={paying} onClose={() => setPaying(false)} title="Pembayaran supplier" wide>
        {paying ? (
          <PaymentForm
            initialSupplierId={pickedRows[0]?.supplier.id ?? supplierId}
            preselect={picked}
            onDone={(p) => {
              setPaying(false);
              setPicked([]);
              setMessage(p.status === 'POSTED' ? `${p.docNo} diposting.` : `${p.docNo} (${formatRupiah(p.amount)}) menunggu approval Manajer Keuangan.`);
            }}
          />
        ) : null}
      </Modal>
    </>
  );
}
