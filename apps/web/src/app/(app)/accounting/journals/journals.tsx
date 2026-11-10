'use client';

import { JOURNAL_SOURCE_TYPES, P, PAYMENT_STATUSES, type JournalSummaryDto, type ManualJournalDto } from '@vantor/contracts';
import { usePathname, useSearchParams } from 'next/navigation';
import { useId, useState } from 'react';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DateInput, DateRangeInput, todayJakarta } from '@/components/date-picker';
import { DataTable, Modal, Notice, PageHeader, Pager, Tabs } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { accKeys, useAccounts, useJournal, useJournals, useManualJournals } from '@/features/accounting/api';
import { AccountSelect, Amount, BranchSelect, DocStatus, day, sourceLabel } from '@/features/accounting/ui';
import { api, ApiError } from '@/lib/api';
import { formatRupiah } from '@/lib/format';

type Tab = 'all' | 'manual' | 'redirected';
const n = (v: string) => Number(String(v).replace(',', '.')) || 0;

/** Journals: every ledger entry (auto & manual), manual journals with approval, redirected ones (ADR-018). */
export function Journals() {
  const params = useSearchParams();
  const pathname = usePathname();
  const [tab, setTab] = useState<Tab>(params.get('redirected') ? 'redirected' : 'all');
  const [openId, setOpenId] = useState<string | null>(params.get('id'));
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const canManage = useCan(P.journal.manage);
  const close = () => {
    setOpenId(null);
    if (params.get('id')) window.history.replaceState(null, '', pathname);
  };
  return (
    <>
      <PageHeader title="Jurnal" description="Semua jurnal di buku besar. Jurnal otomatis dibuat dari dokumen dan tidak bisa diubah; koreksi lewat jurnal manual (disetujui Manajer Keuangan)." actions={canManage ? <Button onClick={() => setCreating(true)}>+ Jurnal manual</Button> : null} />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ key: 'all', label: 'Semua jurnal' }, { key: 'manual', label: 'Jurnal manual' }, { key: 'redirected', label: 'Dialihkan' }]} />
      {message ? <Notice>{message}</Notice> : null}
      {tab === 'manual' ? <ManualList onOpen={setOpenId} /> : <EntryList redirected={tab === 'redirected'} onOpen={setOpenId} />}
      <Modal open={!!openId} onClose={close} title="Detail jurnal" wide>
        {openId ? <JournalDetail id={openId} canReverse={canManage} onReversed={(m) => { close(); setMessage(`${m.docNo} (pembalik) menunggu approval Manajer Keuangan.`); }} /> : null}
      </Modal>
      <Modal open={creating} onClose={() => setCreating(false)} title="Jurnal manual" wide>
        {creating ? <ManualForm onDone={(m) => { setCreating(false); setMessage(m.status === 'POSTED' ? `${m.docNo} diposting.` : `${m.docNo} menunggu approval Manajer Keuangan.`); }} /> : null}
      </Modal>
    </>
  );
}

function EntryList({ redirected, onOpen }: { redirected: boolean; onOpen: (id: string) => void }) {
  const [range, setRange] = useState({ from: '', to: '' });
  const [sourceType, setSourceType] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const { data, isLoading, error } = useJournals({ ...range, sourceType: sourceType || undefined, q: q || undefined, redirected, page });
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <DateRangeInput value={range} onChange={(r) => { setRange(r); setPage(1); }} />
        <Dropdown label="Sumber" variant="filter" prefix="Sumber" value={sourceType} onChange={(v) => { setSourceType(v); setPage(1); }} options={[{ value: '', label: 'Semua' }, ...Object.entries(JOURNAL_SOURCE_TYPES).map(([value, label]) => ({ value, label }))]} />
        <Input aria-label="Cari jurnal" placeholder="Cari nomor / keterangan" className="h-10 w-56" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      </div>
      {redirected ? <p className="px-1 text-[13px] text-muted">Jurnal dari kejadian yang tanggalnya jatuh di periode tertutup, dicatat di tanggal 1 periode terbuka berikutnya. Periksa satu per satu.</p> : null}
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<JournalSummaryDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty={redirected ? 'Tidak ada jurnal yang dialihkan.' : 'Belum ada jurnal.'}
        columns={[
          { key: 'no', header: 'No. jurnal', render: (r) => <button type="button" onClick={() => onOpen(r.id)} className="font-mono text-xs font-medium text-primary hover:underline">{r.entryNo}</button> },
          { key: 'd', header: 'Tanggal', render: (r) => <span className="whitespace-nowrap">{day(r.entryDate)}</span> },
          { key: 's', header: 'Sumber', render: (r) => <span className="whitespace-nowrap">{sourceLabel(r.sourceType)}<span className="block font-mono text-xs text-muted">{r.sourceNo}</span></span> },
          { key: 'desc', header: 'Keterangan', render: (r) => <span>{r.description}{r.redirectedFrom ? <Badge tone="warning">dari {r.redirectedFrom}</Badge> : null}</span> },
          { key: 't', header: 'Nilai', className: 'text-right', render: (r) => <Amount value={r.total} /> },
          { key: 'st', header: '', render: (r) => (r.status === 'REVERSED' ? <DocStatus status="REVERSED" /> : r.kind === 'MANUAL' ? <Badge tone="info">Manual</Badge> : null) },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
    </>
  );
}

function ManualList({ onOpen }: { onOpen: (id: string) => void }) {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const { data, isLoading, error } = useManualJournals({ status: status || undefined, page });
  return (
    <>
      <Dropdown label="Status" variant="filter" prefix="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={[{ value: '', label: 'Semua' }, ...Object.entries(PAYMENT_STATUSES).map(([value, label]) => ({ value, label }))]} />
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<ManualJournalDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty="Belum ada jurnal manual."
        columns={[
          { key: 'no', header: 'Nomor', render: (r) => (r.journalId ? <button type="button" onClick={() => onOpen(r.journalId!)} className="font-mono text-xs font-medium text-primary hover:underline">{r.docNo}</button> : <span className="font-mono text-xs">{r.docNo}</span>) },
          { key: 'd', header: 'Tanggal', render: (r) => day(r.entryDate) },
          { key: 'desc', header: 'Keterangan', render: (r) => <span>{r.description}<span className="block text-xs text-muted">{r.createdBy}{r.reversalOf ? ` · pembalik ${r.reversalOf.entryNo}` : ''}</span></span> },
          { key: 't', header: 'Nilai', className: 'text-right', render: (r) => <Amount value={r.total} /> },
          { key: 's', header: 'Status', render: (r) => <DocStatus status={r.status} /> },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
    </>
  );
}

function JournalDetail({ id, canReverse, onReversed }: { id: string; canReverse: boolean; onReversed: (m: ManualJournalDto) => void }) {
  const { data: j, isLoading, error } = useJournal(id);
  const [date, setDate] = useState(todayJakarta());
  const [err, setErr] = useState<string | null>(null);
  const reverse = useAction((body: object) => api<ManualJournalDto>(`/accounting/journals/${id}/reverse`, { method: 'POST', body }), [accKeys.all]);
  if (isLoading) return <p className="text-sm text-muted">Memuat…</p>;
  if (error || !j) return <Alert>{error?.message ?? 'Tidak ditemukan'}</Alert>;
  const td = j.lines.reduce((s, l) => s + Number(l.debit), 0);
  const tc = j.lines.reduce((s, l) => s + Number(l.credit), 0);
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono font-medium">{j.entryNo}</span>
        <Badge tone={j.kind === 'MANUAL' ? 'info' : 'neutral'}>{j.kind === 'MANUAL' ? 'Manual' : 'Otomatis'}</Badge>
        {j.status === 'REVERSED' ? <DocStatus status="REVERSED" /> : null}
        {j.redirectedFrom ? <Badge tone="warning">dialihkan dari {j.redirectedFrom}</Badge> : null}
      </div>
      <p className="text-muted">
        {day(j.entryDate)} · {sourceLabel(j.sourceType)} {j.sourceNo} — {j.description}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted">
            <tr>
              <th className="py-2 pr-3 font-medium">Akun</th>
              <th className="py-2 pr-3 font-medium">Cabang</th>
              <th className="py-2 pr-3 text-right font-medium">Debit</th>
              <th className="py-2 text-right font-medium">Kredit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {j.lines.map((l) => (
              <tr key={l.lineNo}>
                <td className={`py-2 pr-3 ${Number(l.credit) > 0 ? 'pl-6' : ''}`}>
                  <span className="font-mono text-xs text-muted">{l.account.code}</span> {l.account.name}
                  {l.partner || l.memo ? <span className="block text-xs text-muted">{[l.partner?.name, l.memo].filter(Boolean).join(' · ')}</span> : null}
                </td>
                <td className="py-2 pr-3 text-xs">{l.branch?.code ?? '–'}</td>
                <td className="py-2 pr-3 text-right"><Amount value={l.debit} blankZero /></td>
                <td className="py-2 text-right"><Amount value={l.credit} blankZero /></td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td className="py-2 pr-3">Total</td>
              <td />
              <td className="py-2 pr-3 text-right tabular">{formatRupiah(td.toFixed(2))}</td>
              <td className="py-2 text-right tabular">{formatRupiah(tc.toFixed(2))}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {canReverse && j.kind === 'MANUAL' && j.status === 'POSTED' ? (
        <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
          {err ? <Alert>{err}</Alert> : null}
          <DateInput label="Tanggal pembalik" variant="filter" value={date} onChange={setDate} />
          <Button
            variant="secondary"
            disabled={reverse.isPending}
            onClick={async () => {
              setErr(null);
              try {
                onReversed(await reverse.mutateAsync({ entryDate: date }));
              } catch (e) {
                setErr(e instanceof ApiError ? e.message : 'Gagal');
              }
            }}
          >
            Buat jurnal pembalik
          </Button>
        </div>
      ) : null}
    </div>
  );
}

type Line = { accountId: string; branchId: string; debit: string; credit: string; memo: string };
const EMPTY: Line = { accountId: '', branchId: '', debit: '', credit: '', memo: '' };

function ManualForm({ onDone }: { onDone: (m: ManualJournalDto) => void }) {
  const uid = useId();
  const accounts = useAccounts();
  const [entryDate, setDate] = useState(todayJakarta());
  const [description, setDesc] = useState('');
  const [lines, setLines] = useState<Line[]>([{ ...EMPTY }, { ...EMPTY }]);
  const [err, setErr] = useState<string | null>(null);
  const save = useAction((body: object) => api<ManualJournalDto>('/accounting/manual-journals', { method: 'POST', body }), [accKeys.all]);
  const td = lines.reduce((s, l) => s + n(l.debit), 0);
  const tc = lines.reduce((s, l) => s + n(l.credit), 0);
  const set = (i: number, patch: Partial<Line>) => setLines(lines.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div className="space-y-4">
      {err ? <Alert>{err}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
        <Field label="Tanggal" htmlFor={`${uid}-d`}><DateInput id={`${uid}-d`} value={entryDate} onChange={setDate} /></Field>
        <Field label="Keterangan" htmlFor={`${uid}-k`}><Input id={`${uid}-k`} value={description} onChange={(e) => setDesc(e.target.value)} placeholder="mis. Penyusutan kendaraan November" /></Field>
      </div>
      <div className="space-y-2">
        {lines.map((l, i) => (
          <div key={i} className="grid gap-2 rounded-card bg-surface-2 p-3 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
            <AccountSelect label={`Akun baris ${i + 1}`} value={l.accountId} onChange={(v) => set(i, { accountId: v })} accounts={accounts.data} />
            <BranchSelect label={`Cabang baris ${i + 1}`} value={l.branchId} onChange={(v) => set(i, { branchId: v })} />
            <Input aria-label={`Debit baris ${i + 1}`} inputMode="decimal" placeholder="Debit" className="text-right tabular" value={l.debit} onChange={(e) => set(i, { debit: e.target.value, credit: e.target.value ? '' : l.credit })} />
            <Input aria-label={`Kredit baris ${i + 1}`} inputMode="decimal" placeholder="Kredit" className="text-right tabular" value={l.credit} onChange={(e) => set(i, { credit: e.target.value, debit: e.target.value ? '' : l.debit })} />
            <Button variant="ghost" size="sm" disabled={lines.length <= 2} onClick={() => setLines(lines.filter((_, j) => j !== i))}>Hapus</Button>
          </div>
        ))}
        <Button variant="ghost" size="sm" onClick={() => setLines([...lines, { ...EMPTY }])}>+ Baris</Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-surface-2 px-4 py-3 text-sm">
        <span>
          Debit <strong className="tabular">{formatRupiah(td.toFixed(2))}</strong> · Kredit <strong className="tabular">{formatRupiah(tc.toFixed(2))}</strong>{' '}
          {Math.abs(td - tc) > 0.001 ? <Badge tone="danger">Selisih {formatRupiah(Math.abs(td - tc).toFixed(2))}</Badge> : td > 0 ? <Badge tone="success">Seimbang</Badge> : null}
        </span>
        <Button
          disabled={save.isPending || !description || td <= 0 || Math.abs(td - tc) > 0.001}
          onClick={async () => {
            setErr(null);
            try {
              onDone(await save.mutateAsync({ entryDate, description, lines: lines.filter((l) => l.accountId).map((l) => ({ accountId: l.accountId, branchId: l.branchId, debit: String(n(l.debit)), credit: String(n(l.credit)), memo: l.memo })) }));
            } catch (e) {
              setErr(e instanceof ApiError ? e.message : 'Gagal menyimpan');
            }
          }}
        >
          Ajukan jurnal
        </Button>
      </div>
    </div>
  );
}
