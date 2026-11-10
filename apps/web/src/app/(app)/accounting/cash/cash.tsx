'use client';

import { CASH_VOUCHER_APPROVAL_MIN, P, VOUCHER_KINDS, type CashAccountDto, type CashVoucherDto } from '@vantor/contracts';
import { useId, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { DateInput, todayJakarta } from '@/components/date-picker';
import { DataTable, Modal, Notice, PageHeader, Pager, Panel, Tabs } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { accKeys, useCashAccounts, useCashBook, usePostableAccounts, useVouchers } from '@/features/accounting/api';
import { AccountSelect, Amount, BranchSelect, CashAccountSelect, DocStatus, day, downloadCsv, kindLabel, sourceLabel } from '@/features/accounting/ui';
import { api, ApiError } from '@/lib/api';
import { formatRupiah } from '@/lib/format';

type Tab = 'vouchers' | 'book' | 'accounts';
const n = (v: string) => Number(String(v).replace(',', '.')) || 0;

/** Cash & bank: vouchers (Q5 B), cash book per account, accounts. */
export function Cash() {
  const [tab, setTab] = useState<Tab>('vouchers');
  const [creating, setCreating] = useState<null | 'OUT' | 'IN' | 'TRANSFER'>(null);
  const [message, setMessage] = useState<string | null>(null);
  const canManage = useCan(P.cash.manage);
  const accounts = useCashAccounts();
  return (
    <>
      <PageHeader
        title="Kas & bank"
        description={`Catat kas keluar (biaya), kas masuk, dan transfer antar rekening. Nilai ≥ ${formatRupiah(String(CASH_VOUCHER_APPROVAL_MIN))} disetujui Manajer Keuangan dulu.`}
        actions={
          canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setCreating('OUT')}>+ Kas keluar</Button>
              <Button variant="secondary" onClick={() => setCreating('IN')}>Kas masuk</Button>
              <Button variant="secondary" onClick={() => setCreating('TRANSFER')}>Transfer</Button>
            </div>
          ) : null
        }
      />
      <div className="scrollbar-none -mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
        {(accounts.data ?? [])
          .filter((a) => a.isActive)
          .map((a) => (
            <div key={a.id} className="min-w-52 rounded-tile bg-surface p-4">
              <p className="text-[13px] text-muted">
                {a.name} · {a.branch.code}
              </p>
              <p className="mt-3 text-2xl font-light tabular">{formatRupiah(a.balance)}</p>
            </div>
          ))}
      </div>
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ key: 'vouchers', label: 'Bukti kas/bank' }, { key: 'book', label: 'Buku kas' }, { key: 'accounts', label: 'Rekening' }]} />
      {message ? <Notice>{message}</Notice> : null}
      {tab === 'vouchers' ? <Vouchers /> : tab === 'book' ? <CashBook /> : <Accounts canManage={canManage} />}
      <Modal open={!!creating} onClose={() => setCreating(null)} title={creating ? (VOUCHER_KINDS as Record<string, string>)[creating] : ''} wide>
        {creating ? (
          <VoucherForm
            kind={creating}
            onDone={(v) => {
              setCreating(null);
              setMessage(v.status === 'POSTED' ? `${v.docNo} diposting (${formatRupiah(v.amount)}).` : `${v.docNo} (${formatRupiah(v.amount)}) menunggu approval Manajer Keuangan.`);
            }}
          />
        ) : null}
      </Modal>
    </>
  );
}

function Vouchers() {
  const [kind, setKind] = useState('');
  const [cashAccountId, setCashAccountId] = useState('');
  const [page, setPage] = useState(1);
  const { data, isLoading, error } = useVouchers({ kind: kind || undefined, cashAccountId: cashAccountId || undefined, page });
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Dropdown label="Jenis" variant="filter" prefix="Jenis" value={kind} onChange={(v) => { setKind(v); setPage(1); }} options={[{ value: '', label: 'Semua' }, ...Object.entries(VOUCHER_KINDS).map(([value, label]) => ({ value, label }))]} />
        <CashAccountSelect variant="filter" allowAll value={cashAccountId} onChange={(v) => { setCashAccountId(v); setPage(1); }} />
      </div>
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable<CashVoucherDto>
        rows={data?.data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty="Belum ada bukti kas/bank."
        columns={[
          { key: 'no', header: 'Nomor', render: (r) => <span className="font-mono text-xs">{r.docNo}</span> },
          { key: 'd', header: 'Tanggal', render: (r) => <span className="whitespace-nowrap">{day(r.voucherDate)}</span> },
          { key: 'k', header: 'Jenis', render: (r) => kindLabel(r.kind) },
          {
            key: 'desc',
            header: 'Keterangan',
            render: (r) => (
              <span>
                {r.description}
                <span className="block text-xs text-muted">{r.kind === 'TRANSFER' ? `${r.cashAccount.name} → ${r.toCashAccount?.name}` : `${r.cashAccount.name}${r.partyName ? ` · ${r.partyName}` : ''} · ${r.lines.map((l) => l.account.name).join(', ')}`}</span>
              </span>
            ),
          },
          { key: 'a', header: 'Nilai', className: 'text-right', render: (r) => <Amount value={r.kind === 'OUT' ? `-${r.amount}` : r.amount} strong /> },
          { key: 's', header: 'Status', render: (r) => <DocStatus status={r.status} /> },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}
    </>
  );
}

function CashBook() {
  const today = todayJakarta();
  const [cashAccountId, setCashAccountId] = useState('');
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const { data, isLoading, error } = useCashBook({ cashAccountId, from, to });
  return (
    <Panel
      title="Buku kas/bank"
      subtitle="Mutasi per rekening dengan saldo berjalan"
      actions={
        data ? (
          <Button variant="ghost" size="sm" onClick={() => downloadCsv(`buku-kas-${data.account.code}-${from}-${to}.csv`, [['Tanggal', 'No. jurnal', 'Sumber', 'Keterangan', 'Masuk', 'Keluar', 'Saldo'], ['', '', '', 'Saldo awal', '', '', data.opening], ...data.rows.map((r) => [r.date, r.entryNo, r.sourceNo ?? '', r.description, r.in, r.out, r.balance])])}>
            Ekspor CSV
          </Button>
        ) : null
      }
    >
      <div className="flex flex-wrap items-end gap-2">
        <CashAccountSelect variant="filter" value={cashAccountId} onChange={setCashAccountId} />
        <DateInput label="Dari" variant="filter" value={from} onChange={setFrom} />
        <DateInput label="Sampai" variant="filter" value={to} onChange={setTo} />
      </div>
      {error ? <Alert>{error.message}</Alert> : null}
      {!cashAccountId ? (
        <p className="text-sm text-muted">Pilih rekening untuk melihat mutasinya.</p>
      ) : isLoading || !data ? (
        <p className="text-sm text-muted">Memuat…</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="py-2 pr-3 font-medium">Tanggal</th>
                <th className="py-2 pr-3 font-medium">Keterangan</th>
                <th className="py-2 pr-3 text-right font-medium">Masuk</th>
                <th className="py-2 pr-3 text-right font-medium">Keluar</th>
                <th className="py-2 text-right font-medium">Saldo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              <tr>
                <td className="py-2 pr-3 text-muted">{day(from)}</td>
                <td className="py-2 pr-3 font-medium">Saldo awal</td>
                <td />
                <td />
                <td className="py-2 text-right"><Amount value={data.opening} strong /></td>
              </tr>
              {data.rows.map((r) => (
                <tr key={r.entryId}>
                  <td className="py-2 pr-3 whitespace-nowrap">{day(r.date)}</td>
                  <td className="py-2 pr-3">
                    {r.description}
                    <span className="block text-xs text-muted">{r.entryNo} · {sourceLabel(r.sourceType)}</span>
                  </td>
                  <td className="py-2 pr-3 text-right"><Amount value={r.in} blankZero /></td>
                  <td className="py-2 pr-3 text-right"><Amount value={r.out} blankZero /></td>
                  <td className="py-2 text-right"><Amount value={r.balance} /></td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td />
                <td className="py-2 pr-3">Saldo akhir</td>
                <td className="py-2 pr-3 text-right"><Amount value={data.totalIn} /></td>
                <td className="py-2 pr-3 text-right"><Amount value={data.totalOut} /></td>
                <td className="py-2 text-right"><Amount value={data.closing} strong /></td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function Accounts({ canManage }: { canManage: boolean }) {
  const { data, isLoading } = useCashAccounts();
  const [editing, setEditing] = useState<CashAccountDto | 'new' | null>(null);
  return (
    <>
      {canManage ? (
        <div>
          <Button variant="secondary" onClick={() => setEditing('new')}>+ Rekening</Button>
        </div>
      ) : null}
      <DataTable<CashAccountDto>
        rows={data}
        loading={isLoading}
        rowKey={(r) => r.id}
        columns={[
          { key: 'c', header: 'Kode', render: (r) => (canManage ? <button type="button" className="font-mono text-xs font-medium text-primary hover:underline" onClick={() => setEditing(r)}>{r.code}</button> : <span className="font-mono text-xs">{r.code}</span>) },
          { key: 'n', header: 'Nama', render: (r) => <span>{r.name}<span className="block text-xs text-muted">{r.kind === 'BANK' ? `${r.bankName ?? 'Bank'} ${r.accountNo ?? ''}` : 'Kas tunai'}</span></span> },
          { key: 'b', header: 'Cabang', render: (r) => r.branch.code },
          { key: 'a', header: 'Akun', render: (r) => <span className="font-mono text-xs">{r.account.code}</span> },
          { key: 's', header: 'Saldo', className: 'text-right', render: (r) => <Amount value={r.balance} strong /> },
          { key: 'st', header: 'Status', render: (r) => (r.isActive ? 'Aktif' : 'Nonaktif') },
        ]}
      />
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'Rekening baru' : 'Ubah rekening'}>
        {editing ? <AccountForm current={editing === 'new' ? null : editing} onDone={() => setEditing(null)} /> : null}
      </Modal>
    </>
  );
}

function AccountForm({ current, onDone }: { current: CashAccountDto | null; onDone: () => void }) {
  const uid = useId();
  const [f, setF] = useState({ code: current?.code ?? '', name: current?.name ?? '', kind: current?.kind ?? 'BANK', branchId: current?.branch.id ?? '', bankName: current?.bankName ?? '', accountNo: current?.accountNo ?? '', isActive: current?.isActive ?? true });
  const [err, setErr] = useState<string | null>(null);
  const save = useAction((body: object) => api(current ? `/accounting/cash-accounts/${current.id}` : '/accounting/cash-accounts', { method: current ? 'PUT' : 'POST', body }), [accKeys.all]);
  return (
    <div className="space-y-3">
      {err ? <Alert>{err}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kode" htmlFor={`${uid}-c`}><Input id={`${uid}-c`} value={f.code} disabled={!!current} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
        <Field label="Nama" htmlFor={`${uid}-n`}><Input id={`${uid}-n`} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Jenis" htmlFor={`${uid}-k`}><Dropdown id={`${uid}-k`} value={f.kind} disabled={!!current} onChange={(v) => setF({ ...f, kind: v as 'CASH' | 'BANK' })} options={[{ value: 'BANK', label: 'Bank' }, { value: 'CASH', label: 'Kas tunai' }]} /></Field>
        <Field label="Cabang" htmlFor={`${uid}-b`}><BranchSelect id={`${uid}-b`} value={f.branchId} onChange={(v) => setF({ ...f, branchId: v })} /></Field>
        {f.kind === 'BANK' ? (
          <>
            <Field label="Nama bank" htmlFor={`${uid}-bn`}><Input id={`${uid}-bn`} value={f.bankName} onChange={(e) => setF({ ...f, bankName: e.target.value })} /></Field>
            <Field label="No. rekening" htmlFor={`${uid}-no`}><Input id={`${uid}-no`} value={f.accountNo} onChange={(e) => setF({ ...f, accountNo: e.target.value })} /></Field>
          </>
        ) : null}
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> Aktif</label>
      <p className="text-xs text-muted">Rekening baru otomatis mendapat akun buku besar sendiri di bawah Kas (1-1100) atau Bank (1-1200).</p>
      <Button
        disabled={save.isPending}
        onClick={async () => {
          setErr(null);
          try {
            await save.mutateAsync(f);
            onDone();
          } catch (e) {
            setErr(e instanceof ApiError ? e.message : 'Gagal menyimpan');
          }
        }}
      >
        Simpan
      </Button>
    </div>
  );
}

type Line = { accountId: string; branchId: string; amount: string; memo: string };

function VoucherForm({ kind, onDone }: { kind: 'OUT' | 'IN' | 'TRANSFER'; onDone: (v: CashVoucherDto) => void }) {
  const uid = useId();
  const accounts = usePostableAccounts();
  const cash = useCashAccounts();
  const [cashAccountId, setCashAccountId] = useState('');
  const [toCashAccountId, setTo] = useState('');
  const [voucherDate, setDate] = useState(todayJakarta());
  const [partyName, setParty] = useState('');
  const [reference, setRef] = useState('');
  const [description, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [lines, setLines] = useState<Line[]>([{ accountId: '', branchId: '', amount: '', memo: '' }]);
  const [err, setErr] = useState<string | null>(null);
  const save = useAction((body: object) => api<CashVoucherDto>('/accounting/cash-vouchers', { method: 'POST', body }), [accKeys.all]);
  const cashGl = new Set((cash.data ?? []).map((c) => c.account.id));
  const total = kind === 'TRANSFER' ? n(amount) : lines.reduce((s, l) => s + n(l.amount), 0);
  const branchOfCash = (cash.data ?? []).find((c) => c.id === cashAccountId)?.branch.id ?? '';
  const filter = kind === 'OUT' ? (a: { reportGroup: string }) => a.reportGroup !== 'REVENUE' : kind === 'IN' ? (a: { reportGroup: string }) => !['COGS', 'OPEX'].includes(a.reportGroup) : undefined;
  return (
    <div className="space-y-4">
      {err ? <Alert>{err}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={kind === 'TRANSFER' ? 'Dari rekening' : kind === 'IN' ? 'Masuk ke rekening' : 'Keluar dari rekening'} htmlFor={`${uid}-c`}>
          <CashAccountSelect id={`${uid}-c`} value={cashAccountId} onChange={setCashAccountId} />
        </Field>
        {kind === 'TRANSFER' ? (
          <Field label="Ke rekening" htmlFor={`${uid}-t`}>
            <CashAccountSelect id={`${uid}-t`} value={toCashAccountId} onChange={setTo} exclude={cashAccountId} />
          </Field>
        ) : (
          <Field label={kind === 'OUT' ? 'Dibayar kepada' : 'Diterima dari'} htmlFor={`${uid}-p`}>
            <Input id={`${uid}-p`} value={partyName} onChange={(e) => setParty(e.target.value)} placeholder="Opsional" />
          </Field>
        )}
        <Field label="Tanggal" htmlFor={`${uid}-d`}>
          <DateInput id={`${uid}-d`} value={voucherDate} onChange={setDate} />
        </Field>
        <Field label="No. referensi / nota" htmlFor={`${uid}-r`}>
          <Input id={`${uid}-r`} value={reference} onChange={(e) => setRef(e.target.value)} placeholder="Opsional" />
        </Field>
      </div>
      <Field label="Keterangan" htmlFor={`${uid}-desc`}>
        <Input id={`${uid}-desc`} value={description} onChange={(e) => setDesc(e.target.value)} placeholder={kind === 'OUT' ? 'mis. Listrik gudang November' : kind === 'IN' ? 'mis. Setoran modal' : 'mis. Isi kas toko'} />
      </Field>
      {kind === 'TRANSFER' ? (
        <Field label="Nilai" htmlFor={`${uid}-a`}>
          <Input id={`${uid}-a`} inputMode="decimal" className="text-right tabular" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
      ) : (
        <div className="space-y-2">
          <p className="text-sm font-medium">{kind === 'OUT' ? 'Untuk apa' : 'Dari apa'}</p>
          {lines.map((l, i) => (
            <div key={i} className="grid gap-2 rounded-card bg-surface-2 p-3 sm:grid-cols-[2fr_1fr_1fr_auto]">
              <AccountSelect label={`Akun baris ${i + 1}`} value={l.accountId} onChange={(v) => setLines(lines.map((x, j) => (j === i ? { ...x, accountId: v } : x)))} accounts={accounts.data} filter={(a) => !cashGl.has(a.id) && (!filter || filter(a))} />
              <BranchSelect label={`Cabang baris ${i + 1}`} value={l.branchId || branchOfCash} onChange={(v) => setLines(lines.map((x, j) => (j === i ? { ...x, branchId: v } : x)))} />
              <Input aria-label={`Nilai baris ${i + 1}`} inputMode="decimal" className="text-right tabular" placeholder="Nilai" value={l.amount} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
              <Button variant="ghost" size="sm" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))}>Hapus</Button>
            </div>
          ))}
          <Button variant="ghost" size="sm" onClick={() => setLines([...lines, { accountId: '', branchId: '', amount: '', memo: '' }])}>+ Baris</Button>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-surface-2 px-4 py-3 text-sm">
        <span>
          Total <strong className="tabular">{formatRupiah(total.toFixed(2))}</strong>
          {total >= CASH_VOUCHER_APPROVAL_MIN ? <span className="ml-2 text-xs text-warning">perlu approval</span> : null}
        </span>
        <Button
          disabled={save.isPending || !cashAccountId || !description || total <= 0}
          onClick={async () => {
            setErr(null);
            try {
              const v = await save.mutateAsync({
                kind,
                cashAccountId,
                toCashAccountId,
                voucherDate,
                partyName,
                reference,
                description,
                amount: kind === 'TRANSFER' ? String(n(amount)) : undefined,
                lines: kind === 'TRANSFER' ? [] : lines.map((l) => ({ accountId: l.accountId, branchId: l.branchId || branchOfCash, amount: String(n(l.amount)), memo: l.memo })),
              });
              onDone(v);
            } catch (e) {
              setErr(e instanceof ApiError ? e.message : 'Gagal menyimpan');
            }
          }}
        >
          Simpan
        </Button>
      </div>
    </div>
  );
}
