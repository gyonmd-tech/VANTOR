'use client';

import clsx from 'clsx';
import { useMemo, useState } from 'react';
import { BANK_FORMATS, type BankFormat, type PayPaymentDto, type RunDetailDto } from '@vantor/contracts';
import { Button, Input } from '@/components/ui';
import { Modal } from '@/components/kit';
import { IconCheck, IconClose, IconDownload, IconPlus } from '@/components/icons';
import { Ring, Segmented } from '@/features/hr/ui';
import { downloadBankFile, useCashAccounts, useCreatePayment, useMarkPayment, usePayments, usePayrollAccess } from '../data';
import { card, errText, ItemStatusPill, rp, rpShort } from '../ui';

const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

/** Paying an approved cycle: stages, bank upload files, paid / failed per person (spec P8). */
export function PaymentsTab({ r }: { r: RunDetailDto }) {
  const access = usePayrollAccess();
  const payments = usePayments(r.id);
  const [creating, setCreating] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const list = useMemo(() => payments.data ?? [], [payments.data]);
  const current = list.find((p) => p.id === active) ?? list[list.length - 1] ?? null;
  const payable = r.lines.filter((l) => !l.amounts || Number(l.amounts.net) > 0);
  const items = list.flatMap((p) => p.items);
  const paid = new Set(items.filter((i) => i.status === 'DIBAYAR').map((i) => i.employeeId));
  const pending = new Set(items.filter((i) => i.status === 'TERTUNDA').map((i) => i.employeeId));
  const failed = items.filter((i) => i.status === 'GAGAL' && !paid.has(i.employeeId) && !pending.has(i.employeeId));
  const sum = (ids: Set<string>) => r.lines.filter((l) => ids.has(l.employeeId)).reduce((a, l) => a + Number(l.amounts?.net ?? 0), 0);
  const unpaid = payable.filter((l) => !paid.has(l.employeeId) && !pending.has(l.employeeId));
  const pct = payable.length ? Math.round((paid.size / payable.length) * 100) : 0;
  const open = r.status === 'DISETUJUI' || r.status === 'DIBAYAR_SEBAGIAN';

  return (
    <div className="flex flex-col gap-3">
      <section className={clsx(card, 'flex flex-wrap items-center gap-5 p-5')}>
        <Ring pct={pct} size={64} label={<span className="text-sm font-semibold">{pct}%</span>} />
        <div className="flex flex-wrap gap-6 text-sm">
          <div>
            <p className="text-xs text-muted">Dibayar</p>
            <p className="font-semibold">
              {paid.size} · {r.amountsVisible ? rpShort(String(sum(paid))) : '•••'}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted">Tertunda</p>
            <p className="font-semibold">
              {pending.size} · {r.amountsVisible ? rpShort(String(sum(pending))) : '•••'}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted">Belum masuk tahap</p>
            <p className="font-semibold" data-testid="unpaid-count">
              {unpaid.length}
              {failed.length ? <span className="ml-1 text-danger">(gagal {failed.length})</span> : null}
            </p>
          </div>
        </div>
        <span className="flex-1" />
        {open && access.pay && unpaid.length ? (
          <Button size="sm" onClick={() => setCreating(true)} data-testid="new-stage">
            <IconPlus size={14} /> {list.length ? 'Tahap berikutnya' : 'Buat tahap pembayaran'}
          </Button>
        ) : null}
      </section>

      {list.length ? (
        <div className="grid gap-3 lg:grid-cols-[260px_1fr]">
          <ul className="flex flex-col gap-2">
            {list.map((p) => {
              const done = p.items.filter((i) => i.status !== 'TERTUNDA').length;
              return (
                <li key={p.id}>
                  <button type="button" onClick={() => setActive(p.id)} className={clsx(card, 'w-full p-4 text-left transition', current?.id === p.id ? 'ring-2 ring-hr' : 'hover:-translate-y-px')} data-testid="stage-card">
                    <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">
                      Tahap {p.stage} · {p.date}
                    </p>
                    <p className="mt-0.5 font-semibold">{p.method === 'TRANSFER' ? 'Transfer bank' : 'Tunai'}</p>
                    <p className="text-xs text-muted">
                      {p.items.length} orang · {done === p.items.length ? 'selesai' : `${p.items.length - done} tertunda`}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
          {current ? <StageDetail p={current} canPay={access.pay && open} /> : null}
        </div>
      ) : (
        <p className={clsx(card, 'p-6 text-sm text-muted')}>{payments.isLoading ? 'Memuat…' : 'Belum ada tahap pembayaran. Bayar semua sekaligus atau pecah per kelompok (mis. kantor & toko dulu, gudang menyusul).'}</p>
      )}

      <p className="text-xs text-muted">File bank dibuat saat diunduh dan tidak disimpan. Setiap tanda dibayar membuat jurnal pelunasan utang gaji; transfer gagal tidak mengubah jurnal sampai dibayar ulang.</p>
      <StageModal r={r} open={creating} unpaid={unpaid.map((l) => ({ id: l.employeeId, name: l.name, branch: l.branchCode, net: l.amounts?.net ?? null }))} onClose={() => setCreating(false)} />
    </div>
  );
}

function StageDetail({ p, canPay }: { p: PayPaymentDto; canPay: boolean }) {
  const mark = useMarkPayment();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [format, setFormat] = useState<BankFormat>('BCA');
  const [failing, setFailing] = useState(false);
  const [reason, setReason] = useState('');
  const [dlErr, setDlErr] = useState<string | null>(null);
  const markable = p.items.filter((i) => i.status !== 'DIBAYAR');
  const ids = [...picked].filter((id) => markable.some((i) => i.employeeId === id));
  const toggle = (id: string) => setPicked((s) => (s.has(id) ? (s.delete(id), new Set(s)) : new Set(s.add(id))));
  const doMark = (status: 'DIBAYAR' | 'GAGAL') =>
    mark.mutate(
      { paymentId: p.id, input: { employeeIds: ids, status, ...(status === 'GAGAL' ? { reason } : {}) } },
      {
        onSuccess: () => {
          setPicked(new Set());
          setFailing(false);
          setReason('');
        },
      },
    );
  return (
    <section className={clsx(card, 'flex min-w-0 flex-col gap-3 p-4')} data-testid="stage-detail">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-semibold">
          Tahap {p.stage} · {p.method === 'TRANSFER' ? 'transfer' : 'tunai'} · {p.date}
        </h3>
        {p.method === 'TRANSFER' && canPay ? (
          <span className="flex items-center gap-1.5">
            <select aria-label="Format file bank" className="h-9 rounded-full border border-border bg-surface px-3 text-[13px]" value={format} onChange={(e) => setFormat(e.target.value as BankFormat)}>
              {BANK_FORMATS.map((f) => (
                <option key={f} value={f}>
                  {f === 'CSV' ? 'CSV umum' : f}
                </option>
              ))}
            </select>
            <Button variant="secondary" size="sm" onClick={() => downloadBankFile(p.id, format).then(() => setDlErr(null), (e: unknown) => setDlErr(errText(e)))} data-testid="download-bank">
              <IconDownload size={14} /> Unduh file bank
            </Button>
          </span>
        ) : null}
      </div>
      {dlErr ? <p className="rounded-card bg-danger-soft px-3 py-2 text-sm text-danger">{dlErr}</p> : null}
      {mark.error ? <p className="rounded-card bg-danger-soft px-3 py-2 text-sm text-danger">{errText(mark.error)}</p> : null}
      {canPay && markable.length ? (
        <div className="flex flex-wrap items-center gap-2 rounded-card bg-background px-3 py-2 text-[13px]">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={ids.length === markable.length && markable.length > 0} onChange={(e) => setPicked(new Set(e.target.checked ? markable.map((i) => i.employeeId) : []))} aria-label="Pilih semua yang belum dibayar" />
            {ids.length ? `${ids.length} dipilih` : 'Pilih semua'}
          </label>
          <span className="flex-1" />
          {failing ? (
            <>
              <Input className="h-9 w-60" placeholder="Alasan gagal (mis. rekening tidak aktif)" value={reason} onChange={(e) => setReason(e.target.value)} />
              <Button size="sm" variant="danger" disabled={!ids.length || reason.trim().length < 3 || mark.isPending} onClick={() => doMark('GAGAL')}>
                Simpan gagal
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setFailing(false)}>
                Batal
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="secondary" disabled={!ids.length} onClick={() => setFailing(true)}>
                <IconClose size={14} /> Tandai gagal
              </Button>
              <Button size="sm" disabled={!ids.length || mark.isPending} onClick={() => doMark('DIBAYAR')} data-testid="mark-paid">
                <IconCheck size={14} /> Tandai dibayar
              </Button>
            </>
          )}
        </div>
      ) : null}
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-[11px] font-semibold tracking-wide text-muted uppercase">
              <th className="w-8 pb-2" />
              <th className="pb-2">Karyawan</th>
              <th className="pb-2">Rekening</th>
              <th className="pb-2 text-right">Jumlah</th>
              <th className="pb-2 pl-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {p.items.map((i) => (
              <tr key={i.employeeId}>
                <td className="py-2">{canPay && i.status !== 'DIBAYAR' ? <input type="checkbox" aria-label={`Pilih ${i.name}`} checked={picked.has(i.employeeId)} onChange={() => toggle(i.employeeId)} /> : null}</td>
                <td className="py-2 font-medium">{i.name}</td>
                <td className="py-2 text-muted">{p.method === 'TUNAI' ? 'tunai' : i.accountMasked ? `${i.bankName ?? ''} ${i.accountMasked}` : '—'}</td>
                <td className="py-2 text-right font-semibold whitespace-nowrap tabular-nums">{rp(i.amount)}</td>
                <td className="py-2 pl-3">
                  <ItemStatusPill status={i.status} />
                  {i.reason ? <span className="ml-2 text-xs text-muted">{i.reason}</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function StageModal({ r, open, unpaid, onClose }: { r: RunDetailDto; open: boolean; unpaid: { id: string; name: string; branch: string; net: string | null }[]; onClose: () => void }) {
  const cash = useCashAccounts(open);
  const create = useCreatePayment();
  const [method, setMethod] = useState<'TRANSFER' | 'TUNAI'>('TRANSFER');
  const [date, setDate] = useState(today());
  const [account, setAccount] = useState('');
  const [who, setWho] = useState<'ALL' | 'PICK'>('ALL');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const accounts = (cash.data ?? []).filter((a) => (method === 'TRANSFER' ? a.kind === 'BANK' : a.kind === 'CASH'));
  const chosen = accounts.some((a) => a.id === account) ? account : (accounts[0]?.id ?? '');
  const ids = who === 'ALL' ? [] : [...picked];
  const done = () => {
    create.reset();
    setPicked(new Set());
    onClose();
  };
  return (
    <Modal open={open} onClose={done} title={`Tahap pembayaran · ${r.no}`} wide>
      <div className="flex flex-col gap-4">
        <Segmented
          label="Cara bayar"
          value={method}
          onChange={setMethod}
          options={[
            { key: 'TRANSFER', label: 'Transfer bank (file unggah)' },
            { key: 'TUNAI', label: 'Tunai dari kas' },
          ]}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Rekening sumber
            <select className="h-11 rounded-field border border-border bg-surface px-3 text-sm" value={chosen} onChange={(e) => setAccount(e.target.value)} data-testid="stage-account">
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} · {a.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Tanggal bayar
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
        <Segmented
          label="Siapa yang dibayar"
          value={who}
          onChange={setWho}
          options={[
            { key: 'ALL', label: `Semua yang belum dibayar (${unpaid.length})` },
            { key: 'PICK', label: 'Pilih orang' },
          ]}
        />
        {who === 'PICK' ? (
          <ul className="max-h-64 overflow-y-auto rounded-card border border-border">
            {unpaid.map((u) => (
              <li key={u.id} className="flex items-center gap-2 border-b border-border px-3 py-2 text-[13px] last:border-0">
                <input type="checkbox" aria-label={`Pilih ${u.name}`} checked={picked.has(u.id)} onChange={() => setPicked((s) => (s.has(u.id) ? (s.delete(u.id), new Set(s)) : new Set(s.add(u.id))))} />
                <span className="flex-1">
                  {u.name} <span className="text-xs text-muted">· {u.branch}</span>
                </span>
                <span className="tabular-nums">{rp(u.net)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {create.error ? <p className="rounded-card bg-danger-soft px-3 py-2 text-sm text-danger">{errText(create.error)}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={done}>
            Batal
          </Button>
          <Button size="sm" disabled={!chosen || !date || (who === 'PICK' && !picked.size) || create.isPending} onClick={() => create.mutate({ runId: r.id, input: { employeeIds: ids, date, cashAccountId: chosen, method } }, { onSuccess: done })} data-testid="stage-create">
            Buat tahap
          </Button>
        </div>
      </div>
    </Modal>
  );
}
