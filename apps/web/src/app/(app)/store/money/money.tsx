'use client';

import { P, type SettlementDto, type SettlementPreviewDto, type StoreDepositDto, type VoucherDto } from '@vantor/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { DataTable, Modal, Notice, PageHeader, Pager, Tabs } from '@/components/kit';
import { todayJakarta } from '@/components/date-picker';
import { useCan } from '@/features/auth/use-me';
import { posKeys, useDeposits, useProviders, useSafe, useSettlements, useStoreBanks, useVouchers } from '@/features/pos/api';
import { StoreFilter, useStores } from '@/features/pos/store-ui';
import { api, ApiError } from '@/lib/api';
import { formatDate, formatRupiah } from '@/lib/format';

type Tab = 'deposits' | 'settlements' | 'vouchers';

/** Store safe → bank (ADR-026 §7), card/QRIS payouts with MDR (§6, POS-R15), store vouchers (POS-R11). */
export function StoreMoney() {
  const canCash = useCan(P.posCash.manage);
  const canSettle = useCan(P.posSettlement.manage);
  const [tab, setTab] = useState<Tab>(canCash ? 'deposits' : canSettle ? 'settlements' : 'vouchers');
  const stores = useStores();
  const [branchId, setBranchId] = useState('');
  const [page, setPage] = useState(1);
  const deposits = useDeposits({ branchId, page });
  const settlements = useSettlements({ page }, canSettle);
  const vouchers = useVouchers({ branchId, page });
  const [form, setForm] = useState<'deposit' | 'settle' | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <>
      <PageHeader
        title="Uang toko"
        description="Uang laci masuk ke brankas toko saat sesi ditutup atau diambil Kepala Toko; dari brankas disetor ke bank. Dana QRIS/kartu masuk ke Piutang EDC/QRIS sampai penyedia mencairkannya (dipotong MDR)."
        actions={tab === 'deposits' && canCash ? <Button onClick={() => setForm('deposit')}>+ Setoran ke bank</Button> : tab === 'settlements' && canSettle ? <Button onClick={() => setForm('settle')}>+ Catat pencairan</Button> : undefined}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Tabs<Tab>
          value={tab}
          onChange={(t) => {
            setTab(t);
            setPage(1);
          }}
          tabs={[...(canCash ? [{ key: 'deposits' as const, label: 'Setoran toko' }] : []), ...(canSettle ? [{ key: 'settlements' as const, label: 'Pencairan EDC/QRIS' }] : []), { key: 'vouchers', label: 'Voucher' }]}
        />
        {tab !== 'settlements' ? <StoreFilter value={branchId} onChange={(v) => { setBranchId(v); setPage(1); }} stores={stores.data} /> : null}
      </div>
      {msg ? <Notice>{msg}</Notice> : null}
      {tab === 'deposits' ? (
        <>
          <DataTable<StoreDepositDto>
            rows={deposits.data?.data}
            loading={deposits.isLoading}
            rowKey={(r) => r.id}
            empty="Belum ada setoran."
            columns={[
              { key: 'no', header: 'Nomor', render: (r) => <span className="font-mono text-xs">{r.docNo}</span> },
              { key: 'd', header: 'Tanggal', render: (r) => formatDate(r.depositDate) },
              { key: 's', header: 'Toko', render: (r) => r.branch.code },
              { key: 'b', header: 'Bank', render: (r) => r.bank.name },
              { key: 't', header: 'Diambil', className: 'text-right', render: (r) => <span className="tabular">{formatRupiah(r.amountTaken)}</span> },
              { key: 'r', header: 'Diterima bank', className: 'text-right', render: (r) => <span className="tabular">{formatRupiah(r.amountReceived)}</span> },
              { key: 'x', header: 'Selisih', className: 'text-right', render: (r) => (Number(r.difference) !== 0 ? <span className="tabular text-warning" title={r.reason ?? ''}>{formatRupiah(r.difference)}</span> : '–') },
            ]}
          />
          {deposits.data ? <Pager page={page} pageSize={deposits.data.meta.pageSize} total={deposits.data.meta.total} onPage={setPage} /> : null}
        </>
      ) : tab === 'settlements' ? (
        <>
          <DataTable<SettlementDto>
            rows={settlements.data?.data}
            loading={settlements.isLoading}
            rowKey={(r) => r.id}
            empty="Belum ada pencairan."
            columns={[
              { key: 'no', header: 'Nomor', render: (r) => <span className="font-mono text-xs">{r.docNo}</span> },
              { key: 'p', header: 'Penyedia', render: (r) => r.provider.name },
              { key: 'r', header: 'Transaksi', render: (r) => `${formatDate(r.dateFrom)} – ${formatDate(r.dateTo)} · ${r.payments}` },
              { key: 'g', header: 'Bruto', className: 'text-right', render: (r) => <span className="tabular">{formatRupiah(r.grossAmount)}</span> },
              { key: 'm', header: 'MDR', className: 'text-right', render: (r) => <span className="tabular">{formatRupiah(r.mdrAmount)}</span> },
              { key: 'n', header: 'Diterima', className: 'text-right', render: (r) => <span className="tabular">{formatRupiah(r.receivedAmount)}</span> },
              { key: 'x', header: 'Selisih', className: 'text-right', render: (r) => (Number(r.difference) !== 0 ? <span className="tabular text-warning" title={r.reason ?? ''}>{formatRupiah(r.difference)}</span> : '–') },
            ]}
          />
          {settlements.data ? <Pager page={page} pageSize={settlements.data.meta.pageSize} total={settlements.data.meta.total} onPage={setPage} /> : null}
        </>
      ) : (
        <>
          <DataTable<VoucherDto>
            rows={vouchers.data?.data}
            loading={vouchers.isLoading}
            rowKey={(r) => r.id}
            empty="Belum ada voucher."
            columns={[
              { key: 'c', header: 'Kode', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
              { key: 's', header: 'Toko', render: (r) => r.branch.code },
              { key: 'src', header: 'Dari retur', render: (r) => <span className="font-mono text-xs">{r.sourceNo ?? '–'}</span> },
              { key: 'a', header: 'Nilai', className: 'text-right', render: (r) => <span className="tabular">{formatRupiah(r.amount)}</span> },
              { key: 'b', header: 'Sisa', className: 'text-right', render: (r) => <span className="tabular">{formatRupiah(r.balance)}</span> },
              { key: 'e', header: 'Berlaku s.d.', render: (r) => formatDate(r.expiresOn) },
              { key: 'st', header: 'Status', render: (r) => (r.status === 'ACTIVE' ? <Badge tone="success">Aktif</Badge> : r.status === 'USED' ? <Badge tone="neutral">Terpakai</Badge> : <Badge tone="warning">Kedaluwarsa</Badge>) },
            ]}
          />
          {vouchers.data ? <Pager page={page} pageSize={vouchers.data.meta.pageSize} total={vouchers.data.meta.total} onPage={setPage} /> : null}
        </>
      )}
      <DepositForm open={form === 'deposit'} stores={stores.data ?? []} onClose={() => setForm(null)} onDone={(m) => { setForm(null); setMsg(m); }} />
      <SettleForm open={form === 'settle'} onClose={() => setForm(null)} onDone={(m) => { setForm(null); setMsg(m); }} />
    </>
  );
}

function DepositForm({ open, stores, onClose, onDone }: { open: boolean; stores: { id: string; code: string; name: string }[]; onClose: () => void; onDone: (m: string) => void }) {
  const uid = useId();
  const qc = useQueryClient();
  const banks = useStoreBanks(open);
  const [f, setF] = useState({ branchId: '', bankCashAccountId: '', depositDate: todayJakarta(), amountTaken: '', amountReceived: '', reference: '', reason: '' });
  const safe = useSafe(open ? f.branchId : '');
  const [e, setE] = useState<string | null>(null);
  const diff = (Number(f.amountReceived) || 0) - (Number(f.amountTaken) || 0);
  return (
    <Modal open={open} onClose={onClose} title="Setoran toko ke bank">
      <form
        className="space-y-3"
        onSubmit={async (ev) => {
          ev.preventDefault();
          setE(null);
          try {
            const r = await api<StoreDepositDto>('/store/deposits', { method: 'POST', body: { ...f, reference: f.reference || null, reason: f.reason || null } });
            await qc.invalidateQueries({ queryKey: posKeys.all });
            onDone(`Setoran ${r.docNo} tercatat.`);
          } catch (x) {
            setE(x instanceof ApiError ? x.message : 'Gagal menyimpan');
          }
        }}
      >
        {e ? <Alert>{e}</Alert> : null}
        <Field label="Toko" htmlFor={`${uid}-s`}>
          <select id={`${uid}-s`} className="h-10 w-full rounded-field border border-border bg-surface px-2 text-sm" value={f.branchId} onChange={(x) => setF({ ...f, branchId: x.target.value })}>
            <option value="">Pilih…</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} · {s.name}
              </option>
            ))}
          </select>
        </Field>
        {safe.data ? <p className="text-sm text-muted">Saldo brankas ({safe.data.account.name}): {formatRupiah(safe.data.balance)}</p> : null}
        <Field label="Rekening bank" htmlFor={`${uid}-b`}>
          <select id={`${uid}-b`} className="h-10 w-full rounded-field border border-border bg-surface px-2 text-sm" value={f.bankCashAccountId} onChange={(x) => setF({ ...f, bankCashAccountId: x.target.value })}>
            <option value="">Pilih…</option>
            {(banks.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Tanggal setor" htmlFor={`${uid}-d`}>
          <Input id={`${uid}-d`} type="date" value={f.depositDate} onChange={(x) => setF({ ...f, depositDate: x.target.value })} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Diambil dari brankas" htmlFor={`${uid}-t`}>
            <Input id={`${uid}-t`} inputMode="decimal" className="text-right" value={f.amountTaken} onChange={(x) => setF({ ...f, amountTaken: x.target.value, amountReceived: f.amountReceived || x.target.value })} />
          </Field>
          <Field label="Diterima bank (slip)" htmlFor={`${uid}-r`}>
            <Input id={`${uid}-r`} inputMode="decimal" className="text-right" value={f.amountReceived} onChange={(x) => setF({ ...f, amountReceived: x.target.value })} />
          </Field>
        </div>
        <Field label="No. slip / referensi" htmlFor={`${uid}-ref`}>
          <Input id={`${uid}-ref`} value={f.reference} onChange={(x) => setF({ ...f, reference: x.target.value })} />
        </Field>
        {diff !== 0 ? (
          <Field label={`Alasan selisih ${formatRupiah(String(diff))}`} htmlFor={`${uid}-why`}>
            <Input id={`${uid}-why`} value={f.reason} onChange={(x) => setF({ ...f, reason: x.target.value })} />
          </Field>
        ) : null}
        <Button type="submit" className="w-full" disabled={!f.branchId || !f.bankCashAccountId || !(Number(f.amountTaken) > 0)}>
          Simpan setoran
        </Button>
      </form>
    </Modal>
  );
}

function SettleForm({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const uid = useId();
  const qc = useQueryClient();
  const providers = useProviders(open);
  const banks = useStoreBanks(open);
  const [f, setF] = useState({ providerId: '', dateFrom: todayJakarta(), dateTo: todayJakarta(), bankCashAccountId: '', settleDate: todayJakarta(), receivedAmount: '', reason: '' });
  const pv = useQuery({
    queryKey: posKeys.of('settle-preview', { p: f.providerId, a: f.dateFrom, b: f.dateTo }),
    queryFn: () => api<SettlementPreviewDto>('/store/settlements/preview', { query: { providerId: f.providerId, dateFrom: f.dateFrom, dateTo: f.dateTo } }),
    enabled: open && !!f.providerId && !!f.dateFrom && !!f.dateTo,
  });
  const [e, setE] = useState<string | null>(null);
  const diff = pv.data ? (Number(f.receivedAmount) || 0) - Number(pv.data.expectedNet) : 0;
  return (
    <Modal open={open} onClose={onClose} title="Pencairan EDC/QRIS" wide>
      <form
        className="space-y-3"
        onSubmit={async (ev) => {
          ev.preventDefault();
          setE(null);
          try {
            const r = await api<SettlementDto>('/store/settlements', { method: 'POST', body: { ...f, reason: f.reason || null } });
            await qc.invalidateQueries({ queryKey: posKeys.all });
            onDone(`Pencairan ${r.docNo} tercatat (MDR ${formatRupiah(r.mdrAmount)}).`);
          } catch (x) {
            setE(x instanceof ApiError ? x.message : 'Gagal menyimpan');
          }
        }}
      >
        {e ? <Alert>{e}</Alert> : null}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Penyedia" htmlFor={`${uid}-p`}>
            <select
              id={`${uid}-p`}
              className="h-10 w-full rounded-field border border-border bg-surface px-2 text-sm"
              value={f.providerId}
              onChange={(x) => {
                const p = providers.data?.find((y) => y.id === x.target.value);
                setF({ ...f, providerId: x.target.value, bankCashAccountId: p?.bankCashAccount?.id ?? f.bankCashAccountId });
              }}
            >
              <option value="">Pilih…</option>
              {(providers.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · belum cair {formatRupiah(p.unsettled)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Transaksi dari" htmlFor={`${uid}-a`}>
            <Input id={`${uid}-a`} type="date" value={f.dateFrom} onChange={(x) => setF({ ...f, dateFrom: x.target.value })} />
          </Field>
          <Field label="sampai" htmlFor={`${uid}-b`}>
            <Input id={`${uid}-b`} type="date" value={f.dateTo} onChange={(x) => setF({ ...f, dateTo: x.target.value })} />
          </Field>
        </div>
        {pv.data ? (
          <div className="grid gap-2 rounded-card bg-surface-2 p-3 text-sm sm:grid-cols-4">
            <span>{pv.data.payments} transaksi{pv.data.refunds ? ` · ${pv.data.refunds} refund` : ''}</span>
            <span>Bruto {formatRupiah(pv.data.grossAmount)}</span>
            <span>MDR {Number(pv.data.provider.mdrPct)}% = {formatRupiah(pv.data.mdrAmount)}</span>
            <span className="font-medium">Seharusnya cair {formatRupiah(pv.data.expectedNet)}</span>
          </div>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Rekening bank" htmlFor={`${uid}-k`}>
            <select id={`${uid}-k`} className="h-10 w-full rounded-field border border-border bg-surface px-2 text-sm" value={f.bankCashAccountId} onChange={(x) => setF({ ...f, bankCashAccountId: x.target.value })}>
              <option value="">Pilih…</option>
              {(banks.data ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tanggal dana masuk" htmlFor={`${uid}-d`}>
            <Input id={`${uid}-d`} type="date" value={f.settleDate} onChange={(x) => setF({ ...f, settleDate: x.target.value })} />
          </Field>
          <Field label="Dana diterima" htmlFor={`${uid}-r`}>
            <Input id={`${uid}-r`} inputMode="decimal" className="text-right" placeholder={pv.data?.expectedNet} value={f.receivedAmount} onChange={(x) => setF({ ...f, receivedAmount: x.target.value })} />
          </Field>
        </div>
        {pv.data && f.receivedAmount && Math.abs(diff) >= 0.01 ? (
          <Field label={`Alasan selisih ${formatRupiah(String(Math.round(diff * 100) / 100))}`} htmlFor={`${uid}-w`}>
            <Input id={`${uid}-w`} value={f.reason} onChange={(x) => setF({ ...f, reason: x.target.value })} />
          </Field>
        ) : null}
        <Button type="submit" className="w-full" disabled={!pv.data || pv.data.payments + pv.data.refunds === 0 || !f.bankCashAccountId || f.receivedAmount === ''}>
          Simpan pencairan
        </Button>
      </form>
    </Modal>
  );
}
