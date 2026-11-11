'use client';

import { P, RECEIPT_METHODS, type ArAgingRowDto, type ArItemDto, type CustomerReceiptDto, type ReceiptMethod } from '@vantor/contracts';
import { useId, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DateInput, todayJakarta } from '@/components/date-picker';
import { DataTable, Modal, Notice, PageHeader, Pager, StatCard, Tabs, Textarea } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { Amount, CashAccountSelect } from '@/features/accounting/ui';
import { accKeys } from '@/features/accounting/api';
import { salesKeys, useArAging, useArItems, useArSummary, useReceipts } from '@/features/sales/api';
import { CustomerSelect, SalesStatus, day, methodLabel, useIsFieldSalesman } from '@/features/sales/ui';
import { api, ApiError } from '@/lib/api';
import { formatRupiah } from '@/lib/format';

type Tab = 'ALL' | 'OVERDUE' | 'WEEK' | 'MONTH' | 'LATER' | 'AGING' | 'RECEIPTS' | 'GIRO';

/** AR: due list, aging, receipts (office & field), giros to clear (ADR-020). */
export function Receivables() {
  const [tab, setTab] = useState<Tab>('ALL');
  const [customerId, setCustomerId] = useState('');
  const [page, setPage] = useState(1);
  const [paying, setPaying] = useState<'office' | 'field' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const canReceive = useCan(P.customerReceipt.manage);
  const canCollect = useCan(P.collect.field);
  const field = useIsFieldSalesman();
  const s = useArSummary().data;
  const bucket = ['OVERDUE', 'WEEK', 'MONTH', 'LATER'].includes(tab) ? tab : undefined;
  const ar = useArItems({ customerId: customerId || undefined, bucket, page }, tab !== 'AGING' && tab !== 'RECEIPTS' && tab !== 'GIRO');
  return (
    <>
      <PageHeader
        title="Piutang & penagihan"
        description="Sisa faktur pelanggan, umur piutang, dan pelunasan. Uang tagihan salesman masuk Kas Salesman sampai disetor; giro masuk Giro Diterima sampai dicairkan."
        actions={
          <div className="flex flex-wrap gap-2">
            {canReceive ? <Button onClick={() => setPaying('office')}>+ Pelunasan</Button> : null}
            {canCollect ? <Button variant={canReceive ? 'secondary' : 'primary'} onClick={() => setPaying('field')}>Tagih di lapangan</Button> : null}
          </div>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Lewat jatuh tempo" value={s ? formatRupiah(s.overdue) : '…'} tone={s && Number(s.overdue) > 0 ? 'danger' : undefined} />
        <StatCard label="Jatuh tempo ≤ 7 hari" value={s ? formatRupiah(s.week) : '…'} tone="accent" />
        <StatCard label="8–30 hari" value={s ? formatRupiah(s.month) : '…'} />
        <StatCard label="Total piutang" value={s ? formatRupiah(s.total) : '…'} hint={s ? `${s.openCount} dokumen` : undefined} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Tabs<Tab>
          value={tab}
          onChange={(t) => { setTab(t); setPage(1); }}
          tabs={[
            { key: 'ALL', label: 'Semua' },
            { key: 'OVERDUE', label: 'Lewat tempo' },
            { key: 'WEEK', label: '≤ 7 hari' },
            { key: 'MONTH', label: '8–30 hari' },
            { key: 'LATER', label: '> 30 hari' },
            ...(field ? [] : [{ key: 'AGING' as const, label: 'Umur piutang' }]),
            { key: 'RECEIPTS', label: 'Pelunasan' },
            ...(canReceive ? [{ key: 'GIRO' as const, label: 'Giro belum cair' }] : []),
          ]}
        />
        {tab !== 'AGING' && tab !== 'GIRO' ? <CustomerSelect variant="filter" allowAll value={customerId} onChange={(v) => { setCustomerId(v); setPage(1); }} /> : null}
      </div>
      {message ? <Notice>{message}</Notice> : null}
      {tab === 'AGING' ? (
        <Aging />
      ) : tab === 'RECEIPTS' || tab === 'GIRO' ? (
        <Receipts giro={tab === 'GIRO'} customerId={customerId} onMessage={setMessage} />
      ) : (
        <>
          {ar.error ? <Alert>{ar.error.message}</Alert> : null}
          <DataTable<ArItemDto>
            rows={ar.data?.data}
            loading={ar.isLoading}
            rowKey={(r) => r.id}
            empty="Tidak ada piutang di kelompok ini."
            columns={[
              { key: 'c', header: 'Pelanggan', render: (r) => <span><span className="font-mono text-xs text-muted">{r.customer.code}</span> {r.customer.name}<span className="block text-xs text-muted">{r.salesman?.name ?? ''}</span></span> },
              { key: 'doc', header: 'Dokumen', render: (r) => <span className="font-mono text-xs">{r.kind === 'CREDIT_NOTE' ? 'Nota kredit ' : ''}{r.docNo}</span> },
              { key: 'due', header: 'Jatuh tempo', render: (r) => <span className={r.bucket === 'OVERDUE' ? 'font-semibold text-danger' : ''}>{day(r.dueDate)}{r.bucket === 'OVERDUE' ? ` (${r.daysOverdue} hr)` : ''}</span> },
              { key: 'a', header: 'Nilai', className: 'text-right', render: (r) => <Amount value={r.amount} /> },
              { key: 'o', header: 'Sisa', className: 'text-right', render: (r) => <Amount value={r.outstanding} strong /> },
              { key: 's', header: 'Status', render: (r) => <SalesStatus kind="ar" status={r.status} /> },
            ]}
          />
          {ar.data ? <Pager page={page} pageSize={ar.data.meta.pageSize} total={ar.data.meta.total} onPage={setPage} /> : null}
        </>
      )}
      <Modal open={!!paying} onClose={() => setPaying(null)} title={paying === 'field' ? 'Tagih di lapangan' : 'Pelunasan pelanggan'} wide>
        {paying ? (
          <ReceiptForm
            field={paying === 'field'}
            onDone={(r) => {
              setPaying(null);
              setMessage(`${r.docNo} — ${formatRupiah(r.amount)} (${methodLabel(r.method)}) dicatat${r.collector ? ', masuk Kas Salesman sampai disetor' : ''}.`);
            }}
          />
        ) : null}
      </Modal>
    </>
  );
}

function Aging() {
  const { data, isLoading } = useArAging();
  return (
    <DataTable<ArAgingRowDto>
      rows={data}
      loading={isLoading}
      rowKey={(r) => r.customer.id}
      empty="Tidak ada piutang terbuka."
      columns={[
        { key: 'c', header: 'Pelanggan', render: (r) => <span><span className="font-mono text-xs text-muted">{r.customer.code}</span> {r.customer.name}</span> },
        { key: '0', header: 'Belum jatuh tempo', className: 'text-right', render: (r) => <Amount value={r.current} blankZero /> },
        { key: '1', header: '1–30', className: 'text-right', render: (r) => <Amount value={r.d1_30} blankZero /> },
        { key: '2', header: '31–60', className: 'text-right', render: (r) => <Amount value={r.d31_60} blankZero /> },
        { key: '3', header: '61–90', className: 'text-right', render: (r) => <Amount value={r.d61_90} blankZero /> },
        { key: '4', header: '> 90', className: 'text-right', render: (r) => <Amount value={r.over90} blankZero /> },
        { key: 't', header: 'Total', className: 'text-right', render: (r) => <Amount value={r.total} strong /> },
      ]}
    />
  );
}

function Receipts({ giro, customerId, onMessage }: { giro: boolean; customerId: string; onMessage: (m: string) => void }) {
  const [page, setPage] = useState(1);
  const [clearing, setClearing] = useState<CustomerReceiptDto | null>(null);
  const { data, isLoading, error } = useReceipts({ customerId: customerId || undefined, giroOpen: giro ? 'true' : undefined, page });
  return (
    <>
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<CustomerReceiptDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty={giro ? 'Tidak ada giro yang belum cair.' : 'Belum ada pelunasan.'}
        columns={[
          { key: 'no', header: 'Nomor', render: (r) => <span className="font-mono text-xs">{r.docNo}</span> },
          { key: 'd', header: giro ? 'Jatuh tempo giro' : 'Tanggal', render: (r) => day(giro ? r.giroDueDate : r.receiptDate) },
          { key: 'c', header: 'Pelanggan', render: (r) => <span><span className="font-mono text-xs text-muted">{r.customer.code}</span> {r.customer.name}</span> },
          { key: 'm', header: 'Cara', render: (r) => <span>{methodLabel(r.method)}{r.giroNo ? ` ${r.giroNo} (${r.giroBank ?? ''})` : ''}<span className="block text-xs text-muted">{r.collector ? `ditagih ${r.collector.name}${r.deposit ? ` · disetor ${r.deposit.docNo}` : ' · belum disetor'}` : r.cashAccount.name}</span></span> },
          { key: 'a', header: 'Nilai', className: 'text-right', render: (r) => <Amount value={r.amount} strong /> },
          ...(giro ? [{ key: 'x', header: '', render: (r: CustomerReceiptDto) => (r.collector && !r.deposit ? <span className="text-xs text-muted">setor dulu</span> : <Button size="sm" onClick={() => setClearing(r)}>Cairkan</Button>) }] : []),
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
      <Modal open={!!clearing} onClose={() => setClearing(null)} title="Cairkan giro">
        {clearing ? <ClearGiro r={clearing} onDone={(m) => { setClearing(null); onMessage(m); }} /> : null}
      </Modal>
    </>
  );
}

function ClearGiro({ r, onDone }: { r: CustomerReceiptDto; onDone: (m: string) => void }) {
  const uid = useId();
  const [cashAccountId, setCash] = useState('');
  const [date, setDate] = useState(todayJakarta());
  const [err, setErr] = useState<string | null>(null);
  const save = useAction((body: object) => api<CustomerReceiptDto>(`/sales/receipts/${r.id}/clear-giro`, { method: 'POST', body }), [salesKeys.all, accKeys.all]);
  return (
    <div className="space-y-3">
      {err ? <Alert>{err}</Alert> : null}
      <p className="text-sm">Giro {r.giroNo} ({r.giroBank}) — {formatRupiah(r.amount)} dari {r.customer.name}</p>
      <Field label="Masuk ke rekening bank" htmlFor={`${uid}-c`}><CashAccountSelect id={`${uid}-c`} value={cashAccountId} onChange={setCash} /></Field>
      <Field label="Tanggal cair" htmlFor={`${uid}-d`}><DateInput id={`${uid}-d`} value={date} onChange={setDate} /></Field>
      <Button
        disabled={!cashAccountId || save.isPending}
        onClick={async () => {
          setErr(null);
          try {
            await save.mutateAsync({ cashAccountId, date });
            onDone(`Giro ${r.giroNo} dicairkan.`);
          } catch (e) {
            setErr(e instanceof ApiError ? e.message : 'Gagal');
          }
        }}
      >
        Cairkan
      </Button>
    </div>
  );
}

function ReceiptForm({ field, onDone }: { field: boolean; onDone: (r: CustomerReceiptDto) => void }) {
  const uid = useId();
  const [customerId, setCustomerId] = useState('');
  const [method, setMethod] = useState<ReceiptMethod>(field ? 'CASH' : 'TRANSFER');
  const [cashAccountId, setCash] = useState('');
  const [date, setDate] = useState(todayJakarta());
  const [amount, setAmount] = useState('');
  const [reference, setRef] = useState('');
  const [giroNo, setGiroNo] = useState('');
  const [giroBank, setGiroBank] = useState('');
  const [giroDue, setGiroDue] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const items = useArItems({ customerId, status: 'OPEN', pageSize: 200 }, !!customerId);
  const save = useAction((body: object) => api<CustomerReceiptDto>(field ? '/sales/collections' : '/sales/receipts', { method: 'POST', body }), [salesKeys.all, accKeys.all]);
  const open = items.data?.data ?? [];
  const totalOpen = open.reduce((s, i) => s + Number(i.outstanding), 0);
  const methods = (Object.keys(RECEIPT_METHODS) as ReceiptMethod[]).filter((m) => !field || m !== 'TRANSFER');
  return (
    <div className="space-y-4">
      {err ? <Alert>{err}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Pelanggan" htmlFor={`${uid}-c`}><CustomerSelect id={`${uid}-c`} value={customerId} onChange={setCustomerId} /></Field>
        <Field label="Cara bayar" htmlFor={`${uid}-m`}><Dropdown id={`${uid}-m`} value={method} onChange={(v) => setMethod(v as ReceiptMethod)} options={methods.map((m) => ({ value: m, label: RECEIPT_METHODS[m] }))} /></Field>
        {!field && method !== 'GIRO' ? <Field label="Masuk ke rekening" htmlFor={`${uid}-a`}><CashAccountSelect id={`${uid}-a`} value={cashAccountId} onChange={setCash} /></Field> : null}
        <Field label="Tanggal" htmlFor={`${uid}-d`}><DateInput id={`${uid}-d`} value={date} onChange={setDate} /></Field>
        <Field label="Nilai" htmlFor={`${uid}-n`} hint={customerId ? `Sisa piutang ${formatRupiah(totalOpen.toFixed(2))} — dialokasikan ke faktur tertua dulu` : undefined}>
          <Input id={`${uid}-n`} inputMode="decimal" className="h-12 text-right text-base tabular" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        {method === 'GIRO' ? (
          <>
            <Field label="No. giro" htmlFor={`${uid}-g`}><Input id={`${uid}-g`} value={giroNo} onChange={(e) => setGiroNo(e.target.value)} /></Field>
            <Field label="Bank giro" htmlFor={`${uid}-b`}><Input id={`${uid}-b`} value={giroBank} onChange={(e) => setGiroBank(e.target.value)} /></Field>
            <Field label="Jatuh tempo giro" htmlFor={`${uid}-gd`}><DateInput id={`${uid}-gd`} value={giroDue} onChange={setGiroDue} /></Field>
          </>
        ) : (
          <Field label="Referensi" htmlFor={`${uid}-r`}><Input id={`${uid}-r`} value={reference} onChange={(e) => setRef(e.target.value)} placeholder="Opsional" /></Field>
        )}
      </div>
      {open.length ? (
        <ul className="divide-y divide-border rounded-card border border-border text-sm">
          {open.map((i) => (
            <li key={i.id} className="flex justify-between px-3 py-2"><span><span className="font-mono text-xs">{i.docNo}</span> · jatuh tempo {day(i.dueDate)}</span><Amount value={i.outstanding} /></li>
          ))}
        </ul>
      ) : null}
      <Field label="Catatan" htmlFor={`${uid}-x`}><Textarea id={`${uid}-x`} rows={1} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <Button
        className="h-12 w-full sm:w-auto"
        disabled={save.isPending || !customerId || !(Number(amount) > 0)}
        onClick={async () => {
          setErr(null);
          try {
            onDone(await save.mutateAsync({ customerId, method, cashAccountId, receiptDate: date, amount, reference, giroNo, giroBank, giroDueDate: giroDue, notes, allocations: [] }));
          } catch (e) {
            setErr(e instanceof ApiError ? e.message : 'Gagal menyimpan');
          }
        }}
      >
        Simpan pelunasan
      </Button>
    </div>
  );
}
