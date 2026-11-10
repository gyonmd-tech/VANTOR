'use client';

import type { ReportColumn, ReportSection } from '@vantor/contracts';
import { useState } from 'react';
import { Alert, Badge, Button } from '@/components/ui';
import { DateInput, todayJakarta } from '@/components/date-picker';
import { Panel, Tabs } from '@/components/kit';
import { useAccounts, useBalanceSheet, useCashFlow, useLedger, useProfitLoss, useTrialBalance } from '@/features/accounting/api';
import { AccountSelect, Amount, BranchSelect, day, downloadCsv, groupLabel, sourceLabel } from '@/features/accounting/ui';

type Tab = 'pl' | 'bs' | 'tb' | 'gl' | 'cf';

/** Financial reports (spec m4 C10), per branch or compared across branches (Q3 B). */
export function Reports() {
  const today = todayJakarta();
  const [tab, setTab] = useState<Tab>('pl');
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [branchId, setBranchId] = useState('');
  const [byBranch, setByBranch] = useState(false);
  const q = { from, to, branchId: branchId || undefined, byBranch };
  return (
    <>
      <header className="px-1">
        <h1 className="text-[28px] leading-tight font-normal tracking-tight">Laporan keuangan</h1>
        <p className="mt-1 text-[13px] text-muted">Disusun langsung dari jurnal (acuan SAK EP). Pilih periode dan cabang, atau bandingkan semua cabang dalam satu tabel.</p>
      </header>
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'pl', label: 'Laba rugi' },
          { key: 'bs', label: 'Neraca' },
          { key: 'tb', label: 'Neraca saldo' },
          { key: 'gl', label: 'Buku besar' },
          { key: 'cf', label: 'Arus kas' },
        ]}
      />
      <div className="flex flex-wrap items-end gap-2">
        {tab !== 'bs' ? <DateInput label="Dari" variant="filter" value={from} onChange={setFrom} /> : null}
        <DateInput label={tab === 'bs' ? 'Per tanggal' : 'Sampai'} variant="filter" value={to} onChange={setTo} />
        <BranchSelect variant="filter" allowAll value={branchId} onChange={setBranchId} />
        {tab === 'pl' || tab === 'bs' ? (
          <label className="flex h-10 items-center gap-2 rounded-full bg-surface px-4 text-[13px]">
            <input type="checkbox" checked={byBranch} onChange={(e) => setByBranch(e.target.checked)} /> Per cabang
          </label>
        ) : null}
      </div>
      {tab === 'pl' ? <ProfitLoss q={q} /> : tab === 'bs' ? <BalanceSheet q={q} /> : tab === 'tb' ? <TrialBalance q={q} /> : tab === 'gl' ? <Ledger q={q} /> : <CashFlow q={q} />}
    </>
  );
}

type Q = { from: string; to: string; branchId?: string; byBranch: boolean };

function SectionRows({ s, cols }: { s: ReportSection; cols: ReportColumn[] }) {
  return (
    <>
      <tr>
        <td colSpan={cols.length + 1} className="pt-4 pb-1 text-xs font-medium tracking-wide text-muted uppercase">{s.label}</td>
      </tr>
      {s.rows.map((r) => (
        <tr key={r.account.id} className="border-b border-border/60">
          <td className="py-1.5 pr-3"><span className="font-mono text-xs text-muted">{r.account.code}</span> {r.account.name}</td>
          {r.values.map((v, i) => <td key={i} className="py-1.5 pl-3 text-right"><Amount value={v} blankZero /></td>)}
        </tr>
      ))}
      <tr className="font-medium">
        <td className="py-1.5 pr-3">Jumlah {s.label.toLowerCase()}</td>
        {s.totals.map((v, i) => <td key={i} className="py-1.5 pl-3 text-right"><Amount value={v} /></td>)}
      </tr>
    </>
  );
}

function TotalRow({ label, values, strong }: { label: string; values: string[]; strong?: boolean }) {
  return (
    <tr className={strong ? 'border-t-2 border-foreground font-semibold' : 'border-t border-border font-medium'}>
      <td className="py-2 pr-3">{label}</td>
      {values.map((v, i) => <td key={i} className="py-2 pl-3 text-right"><Amount value={v} strong={strong} /></td>)}
    </tr>
  );
}

function Head({ cols }: { cols: ReportColumn[] }) {
  return (
    <thead className="text-xs text-muted">
      <tr>
        <th className="py-2 pr-3 text-left font-medium">Akun</th>
        {cols.map((c) => <th key={c.key} className="py-2 pl-3 text-right font-medium whitespace-nowrap">{c.label}</th>)}
      </tr>
    </thead>
  );
}

const sectionCsv = (cols: ReportColumn[], secs: ReportSection[]) => secs.flatMap((s) => [[s.label, ...cols.map(() => '')], ...s.rows.map((r) => [`${r.account.code} ${r.account.name}`, ...r.values]), [`Jumlah ${s.label}`, ...s.totals]]);

function ProfitLoss({ q }: { q: Q }) {
  const { data, isLoading, error } = useProfitLoss(q);
  if (error) return <Alert>{error.message}</Alert>;
  if (isLoading || !data) return <p className="text-sm text-muted">Memuat…</p>;
  const sec = (g: string) => data.sections.find((s) => s.group === g)!;
  return (
    <Panel
      title="Laba rugi"
      subtitle={`${day(data.from)} – ${day(data.to)}`}
      actions={<Button variant="ghost" size="sm" onClick={() => downloadCsv(`laba-rugi-${data.from}-${data.to}.csv`, [['Akun', ...data.columns.map((c) => c.label)], ...sectionCsv(data.columns, data.sections), ['Laba bersih', ...data.netIncome]])}>Ekspor CSV</Button>}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <Head cols={data.columns} />
          <tbody>
            <SectionRows s={sec('REVENUE')} cols={data.columns} />
            <SectionRows s={sec('COGS')} cols={data.columns} />
            <TotalRow label="Laba kotor" values={data.grossProfit} />
            <SectionRows s={sec('OPEX')} cols={data.columns} />
            <TotalRow label="Laba usaha" values={data.operatingIncome} />
            <SectionRows s={sec('OTHER_INCOME')} cols={data.columns} />
            <SectionRows s={sec('OTHER_EXPENSE')} cols={data.columns} />
            <TotalRow label="Laba (rugi) bersih" values={data.netIncome} strong />
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function BalanceSheet({ q }: { q: Q }) {
  const { data, isLoading, error } = useBalanceSheet(q);
  if (error) return <Alert>{error.message}</Alert>;
  if (isLoading || !data) return <p className="text-sm text-muted">Memuat…</p>;
  return (
    <Panel
      title="Neraca"
      subtitle={`Per ${day(data.asOf)}`}
      actions={
        <div className="flex items-center gap-2">
          {data.balanced ? <Badge tone="success">Seimbang</Badge> : <Badge tone="danger">Tidak seimbang</Badge>}
          <Button variant="ghost" size="sm" onClick={() => downloadCsv(`neraca-${data.asOf}.csv`, [['Akun', ...data.columns.map((c) => c.label)], ...sectionCsv(data.columns, [...data.assets, ...data.liabilities, ...data.equity]), ['Laba berjalan', ...data.currentEarnings], ['Total aset', ...data.totalAssets], ['Total kewajiban & ekuitas', ...data.totalLiabilitiesEquity]])}>Ekspor CSV</Button>
        </div>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <Head cols={data.columns} />
          <tbody>
            {data.assets.map((s) => <SectionRows key={s.group} s={s} cols={data.columns} />)}
            <TotalRow label="Total aset" values={data.totalAssets} strong />
            {data.liabilities.map((s) => <SectionRows key={s.group} s={s} cols={data.columns} />)}
            {data.equity.map((s) => <SectionRows key={s.group} s={s} cols={data.columns} />)}
            <tr>
              <td className="py-1.5 pr-3">Laba berjalan</td>
              {data.currentEarnings.map((v, i) => <td key={i} className="py-1.5 pl-3 text-right"><Amount value={v} /></td>)}
            </tr>
            <TotalRow label="Total kewajiban & ekuitas" values={data.totalLiabilitiesEquity} strong />
          </tbody>
        </table>
      </div>
      {data.columns.length > 1 ? <p className="text-xs text-muted">Per cabang, utang dan kas dicatat di cabang dokumennya, jadi kolom cabang tidak harus seimbang sendiri; kolom Total yang seimbang.</p> : null}
    </Panel>
  );
}

function TrialBalance({ q }: { q: Q }) {
  const { data, isLoading, error } = useTrialBalance(q);
  if (error) return <Alert>{error.message}</Alert>;
  if (isLoading || !data) return <p className="text-sm text-muted">Memuat…</p>;
  return (
    <Panel
      title="Neraca saldo"
      subtitle={`${day(data.from)} – ${day(data.to)} · saldo positif = debit`}
      actions={
        <div className="flex items-center gap-2">
          {data.balanced ? <Badge tone="success">Seimbang</Badge> : <Badge tone="danger">Tidak seimbang</Badge>}
          <Button variant="ghost" size="sm" onClick={() => downloadCsv(`neraca-saldo-${data.from}-${data.to}.csv`, [['Kode', 'Akun', 'Saldo awal', 'Debit', 'Kredit', 'Saldo akhir'], ...data.rows.map((r) => [r.account.code, r.account.name, r.opening, r.debit, r.credit, r.closing])])}>Ekspor CSV</Button>
        </div>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th className="py-2 pr-3 text-left font-medium">Akun</th>
              <th className="py-2 pl-3 text-left font-medium">Kelompok</th>
              <th className="py-2 pl-3 text-right font-medium">Saldo awal</th>
              <th className="py-2 pl-3 text-right font-medium">Debit</th>
              <th className="py-2 pl-3 text-right font-medium">Kredit</th>
              <th className="py-2 pl-3 text-right font-medium">Saldo akhir</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {data.rows.map((r) => (
              <tr key={r.account.id}>
                <td className="py-1.5 pr-3"><span className="font-mono text-xs text-muted">{r.account.code}</span> {r.account.name}</td>
                <td className="py-1.5 pl-3 text-xs text-muted">{groupLabel(r.account.reportGroup)}</td>
                <td className="py-1.5 pl-3 text-right"><Amount value={r.opening} blankZero /></td>
                <td className="py-1.5 pl-3 text-right"><Amount value={r.debit} blankZero /></td>
                <td className="py-1.5 pl-3 text-right"><Amount value={r.credit} blankZero /></td>
                <td className="py-1.5 pl-3 text-right"><Amount value={r.closing} /></td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td className="py-2 pr-3" colSpan={3}>Total mutasi</td>
              <td className="py-2 pl-3 text-right"><Amount value={data.totals.debit} /></td>
              <td className="py-2 pl-3 text-right"><Amount value={data.totals.credit} /></td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function Ledger({ q }: { q: Q }) {
  const accounts = useAccounts();
  const [accountId, setAccountId] = useState('');
  const { data, isLoading, error } = useLedger({ accountId, from: q.from, to: q.to, branchId: q.branchId });
  return (
    <Panel
      title="Buku besar"
      subtitle="Mutasi satu akun dengan saldo berjalan"
      actions={data ? <Button variant="ghost" size="sm" onClick={() => downloadCsv(`buku-besar-${data.account.code}-${data.from}-${data.to}.csv`, [['Tanggal', 'No. jurnal', 'Sumber', 'Keterangan', 'Cabang', 'Debit', 'Kredit', 'Saldo'], ['', '', '', 'Saldo awal', '', '', '', data.opening], ...data.rows.map((r) => [r.date, r.entryNo, r.sourceNo ?? '', r.description, r.branch ?? '', r.debit, r.credit, r.balance])])}>Ekspor CSV</Button> : null}
    >
      <div className="max-w-md">
        <AccountSelect label="Akun" value={accountId} onChange={setAccountId} accounts={accounts.data} />
      </div>
      {error ? <Alert>{error.message}</Alert> : null}
      {!accountId ? (
        <p className="text-sm text-muted">Pilih akun.</p>
      ) : isLoading || !data ? (
        <p className="text-sm text-muted">Memuat…</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="py-2 pr-3 font-medium">Tanggal</th>
                <th className="py-2 pr-3 font-medium">Keterangan</th>
                <th className="py-2 pr-3 font-medium">Cabang</th>
                <th className="py-2 pr-3 text-right font-medium">Debit</th>
                <th className="py-2 pr-3 text-right font-medium">Kredit</th>
                <th className="py-2 text-right font-medium">Saldo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              <tr><td className="py-1.5 pr-3 text-muted">{day(data.from)}</td><td className="py-1.5 pr-3 font-medium" colSpan={4}>Saldo awal</td><td className="py-1.5 text-right"><Amount value={data.opening} strong /></td></tr>
              {data.rows.map((r, i) => (
                <tr key={`${r.entryId}-${i}`}>
                  <td className="py-1.5 pr-3 whitespace-nowrap">{day(r.date)}</td>
                  <td className="py-1.5 pr-3">{r.description}<span className="block text-xs text-muted">{r.entryNo} · {sourceLabel(r.sourceType)}</span></td>
                  <td className="py-1.5 pr-3 text-xs">{r.branch ?? '–'}</td>
                  <td className="py-1.5 pr-3 text-right"><Amount value={r.debit} blankZero /></td>
                  <td className="py-1.5 pr-3 text-right"><Amount value={r.credit} blankZero /></td>
                  <td className="py-1.5 text-right"><Amount value={r.balance} /></td>
                </tr>
              ))}
              <tr className="font-semibold"><td /><td className="py-2 pr-3" colSpan={2}>Saldo akhir</td><td className="py-2 pr-3 text-right"><Amount value={data.totalDebit} /></td><td className="py-2 pr-3 text-right"><Amount value={data.totalCredit} /></td><td className="py-2 text-right"><Amount value={data.closing} strong /></td></tr>
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function CashFlow({ q }: { q: Q }) {
  const { data, isLoading, error } = useCashFlow(q);
  if (error) return <Alert>{error.message}</Alert>;
  if (isLoading || !data) return <p className="text-sm text-muted">Memuat…</p>;
  return (
    <Panel
      title="Arus kas"
      subtitle={`${day(data.from)} – ${day(data.to)} · metode langsung dari rekening kas & bank`}
      actions={<Button variant="ghost" size="sm" onClick={() => downloadCsv(`arus-kas-${data.from}-${data.to}.csv`, [['Keterangan', 'Nilai'], ['Saldo awal', data.opening], ...data.sections.flatMap((s) => [[s.label, ''], ...s.rows.map((r) => [r.label, r.amount]), [`Jumlah ${s.label}`, s.total]]), ['Saldo akhir', data.closing]])}>Ekspor CSV</Button>}
    >
      <table className="w-full max-w-2xl text-sm">
        <tbody>
          <tr className="font-medium"><td className="py-2">Saldo kas & bank awal</td><td className="py-2 text-right"><Amount value={data.opening} /></td></tr>
          {data.sections
            .filter((s) => s.rows.length)
            .map((s) => (
              <SectionCf key={s.key} label={s.label} rows={s.rows} total={s.total} />
            ))}
          <tr className="border-t border-border font-medium"><td className="py-2">Kenaikan (penurunan) kas</td><td className="py-2 text-right"><Amount value={data.netChange} /></td></tr>
          <tr className="border-t-2 border-foreground font-semibold"><td className="py-2">Saldo kas & bank akhir</td><td className="py-2 text-right"><Amount value={data.closing} strong /></td></tr>
        </tbody>
      </table>
    </Panel>
  );
}

function SectionCf({ label, rows, total }: { label: string; rows: { label: string; amount: string }[]; total: string }) {
  return (
    <>
      <tr><td colSpan={2} className="pt-4 pb-1 text-xs font-medium tracking-wide text-muted uppercase">{label}</td></tr>
      {rows.map((r) => (
        <tr key={r.label} className="border-b border-border/60"><td className="py-1.5 pr-3">{r.label}</td><td className="py-1.5 text-right"><Amount value={r.amount} /></td></tr>
      ))}
      <tr className="font-medium"><td className="py-1.5">Jumlah</td><td className="py-1.5 text-right"><Amount value={total} /></td></tr>
    </>
  );
}
