'use client';

import { P, type CollectorBalanceDto, type CustomerReceiptDto, type SalesmanDepositDto } from '@vantor/contracts';
import { useId, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { DateInput, todayJakarta } from '@/components/date-picker';
import { Checkbox, DataTable, Modal, Notice, PageHeader, Pager } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { accKeys } from '@/features/accounting/api';
import { Amount, CashAccountSelect } from '@/features/accounting/ui';
import { salesKeys, useCollectorBalances, useDeposits, useReceipts } from '@/features/sales/api';
import { day, methodLabel } from '@/features/sales/ui';
import { api, ApiError } from '@/lib/api';
import { formatRupiah } from '@/lib/format';

/** Money still with salesmen, and their deposits to the office (SAL-R10). */
export function Deposits() {
  const [page, setPage] = useState(1);
  const [depositing, setDepositing] = useState<CollectorBalanceDto | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const canReceive = useCan(P.customerReceipt.manage);
  const balances = useCollectorBalances();
  const { data, isLoading, error } = useDeposits({ page });
  return (
    <>
      <PageHeader title="Setoran salesman" description="Uang tunai & giro yang ditagih salesman di lapangan, sampai disetor ke kantor. Kekurangan setoran wajib diberi alasan dan dicatat sebagai selisih kas." />
      {message ? <Notice>{message}</Notice> : null}
      <DataTable<CollectorBalanceDto>
        rows={balances.data}
        loading={balances.isLoading}
        rowKey={(r) => r.salesman.id}
        empty="Tidak ada uang yang belum disetor."
        columns={[
          { key: 's', header: 'Salesman', render: (r) => r.salesman.name },
          { key: 'n', header: 'Tagihan', className: 'text-right tabular', render: (r) => r.count },
          { key: 'o', header: 'Tertua', render: (r) => day(r.oldest) },
          { key: 'c', header: 'Tunai', className: 'text-right', render: (r) => <Amount value={r.cash} strong /> },
          { key: 'g', header: 'Giro', className: 'text-right', render: (r) => <Amount value={r.giro} blankZero /> },
          ...(canReceive ? [{ key: 'x', header: '', render: (r: CollectorBalanceDto) => <Button size="sm" onClick={() => setDepositing(r)}>Terima setoran</Button> }] : []),
        ]}
      />
      <h2 className="px-1 pt-2 text-lg font-medium">Riwayat setoran</h2>
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<SalesmanDepositDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty="Belum ada setoran."
        columns={[
          { key: 'no', header: 'Nomor', render: (r) => <span className="font-mono text-xs">{r.docNo}</span> },
          { key: 'd', header: 'Tanggal', render: (r) => day(r.depositDate) },
          { key: 's', header: 'Salesman', render: (r) => r.salesman.name },
          { key: 'r', header: 'Tunai diterima', className: 'text-right', render: (r) => <Amount value={r.receivedCash} /> },
          { key: 'g', header: 'Giro', className: 'text-right', render: (r) => <Amount value={r.giroAmount} blankZero /> },
          { key: 'k', header: 'Kurang', className: 'text-right', render: (r) => (Number(r.shortage) ? <span title={r.reason ?? ''}><Amount value={`-${r.shortage}`} /></span> : '—') },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={!!depositing} onClose={() => setDepositing(null)} title={`Setoran ${depositing?.salesman.name ?? ''}`} wide>
        {depositing ? <DepositForm b={depositing} onDone={(d) => { setDepositing(null); setMessage(`${d.docNo} — ${formatRupiah(d.receivedCash)} diterima${Number(d.shortage) ? `, kurang ${formatRupiah(d.shortage)}` : ''}.`); }} /> : null}
      </Modal>
    </>
  );
}

function DepositForm({ b, onDone }: { b: CollectorBalanceDto; onDone: (d: SalesmanDepositDto) => void }) {
  const uid = useId();
  const recs = useReceipts({ collectorId: b.salesman.id, undeposited: 'true', pageSize: 200 });
  const [picked, setPicked] = useState<string[] | null>(null);
  const [cashAccountId, setCash] = useState('');
  const [date, setDate] = useState(todayJakarta());
  const [received, setReceived] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const save = useAction((body: object) => api<SalesmanDepositDto>('/sales/deposits', { method: 'POST', body }), [salesKeys.all, accKeys.all]);
  const rows: CustomerReceiptDto[] = recs.data?.data ?? [];
  const chosen = picked ?? rows.map((r) => r.id);
  const cash = rows.filter((r) => chosen.includes(r.id) && r.method !== 'GIRO').reduce((s, r) => s + Number(r.amount), 0);
  const short = cash - Number(received || 0);
  return (
    <div className="space-y-3">
      {err ? <Alert>{err}</Alert> : null}
      <ul className="divide-y divide-border rounded-card border border-border text-sm" aria-label="Tagihan yang disetor">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center justify-between px-3 py-2">
            <Checkbox label={<span><span className="font-mono text-xs">{r.docNo}</span> {r.customer.name} · {methodLabel(r.method)}{r.giroNo ? ` ${r.giroNo}` : ''}</span>} checked={chosen.includes(r.id)} onChange={(e) => setPicked(e.target.checked ? [...chosen, r.id] : chosen.filter((x) => x !== r.id))} />
            <Amount value={r.amount} />
          </li>
        ))}
      </ul>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Masuk ke rekening" htmlFor={`${uid}-c`}><CashAccountSelect id={`${uid}-c`} value={cashAccountId} onChange={setCash} /></Field>
        <Field label="Tanggal" htmlFor={`${uid}-d`}><DateInput id={`${uid}-d`} value={date} onChange={setDate} /></Field>
        <Field label="Tunai diterima" htmlFor={`${uid}-r`} hint={`Seharusnya ${formatRupiah(cash.toFixed(2))}`}><Input id={`${uid}-r`} inputMode="decimal" className="text-right tabular" value={received} onChange={(e) => setReceived(e.target.value)} /></Field>
      </div>
      {short > 0.004 ? <Field label={`Alasan kurang ${formatRupiah(short.toFixed(2))}`} htmlFor={`${uid}-x`}><Input id={`${uid}-x`} value={reason} onChange={(e) => setReason(e.target.value)} /></Field> : null}
      <Button
        disabled={save.isPending || !cashAccountId || chosen.length === 0 || received === ''}
        onClick={async () => {
          setErr(null);
          try {
            onDone(await save.mutateAsync({ salesmanId: b.salesman.id, cashAccountId, depositDate: date, receivedCash: received, reason, receiptIds: chosen }));
          } catch (e) {
            setErr(e instanceof ApiError ? e.message : 'Gagal');
          }
        }}
      >
        Terima setoran
      </Button>
    </div>
  );
}
