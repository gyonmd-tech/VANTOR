'use client';

import { CASH_MOVE_KINDS, P, PAYMENT_METHODS, PETTY_CATEGORIES, type CashMoveDto, type DenominationCount, type PosSessionSummaryDto, type SaleSummaryDto } from '@vantor/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { DataTable, Modal, Notice, PageHeader, Pager, Tabs } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { posKeys, useStoreSale, useStoreSales, useStoreSession, useStoreSessions } from '@/features/pos/api';
import { Receipt } from '@/features/pos/receipt';
import { SessionBadge, StoreFilter, useStores } from '@/features/pos/store-ui';
import { SessionSummary } from '@/features/pos/session-summary';
import { DenominationCounter, countTotal } from '@/features/pos/count';
import { api, ApiError } from '@/lib/api';
import { formatDateTime, formatRupiah } from '@/lib/format';

type Tab = 'sessions' | 'sales';

/** Drawer sessions (POS-R05: verify variances) and receipts of the stores (spec m7 P2, P8). */
export function Sessions() {
  const stores = useStores();
  const [tab, setTab] = useState<Tab>('sessions');
  const [branchId, setBranchId] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const sessions = useStoreSessions({ branchId, status, page });
  const sales = useStoreSales({ branchId, q, page });
  const [open, setOpen] = useState<string | null>(null);
  const [sale, setSale] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Sesi kasir & struk" description="Setiap kasir punya sesi laci sendiri. Selisih di atas batas diverifikasi Kepala Toko; struk bisa dicari dan dicetak ulang." />
      <div className="flex flex-wrap items-center gap-2">
        <Tabs<Tab>
          value={tab}
          onChange={(t) => {
            setTab(t);
            setPage(1);
          }}
          tabs={[
            { key: 'sessions', label: 'Sesi laci' },
            { key: 'sales', label: 'Struk' },
          ]}
        />
        <StoreFilter value={branchId} onChange={(v) => { setBranchId(v); setPage(1); }} stores={stores.data} />
        {tab === 'sessions' ? (
          <select aria-label="Status sesi" className="h-10 rounded-field border border-border bg-surface px-3 text-sm" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">Semua status</option>
            <option value="OPEN">Berjalan</option>
            <option value="TO_VERIFY">Perlu verifikasi</option>
            <option value="CLOSED">Ditutup</option>
            <option value="VERIFIED">Diverifikasi</option>
          </select>
        ) : (
          <Input aria-label="Cari nomor struk" placeholder="Nomor struk" className="w-56 font-mono" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        )}
      </div>
      {msg ? <Notice>{msg}</Notice> : null}
      {tab === 'sessions' ? (
        <>
          <DataTable<PosSessionSummaryDto>
            rows={sessions.data?.data}
            loading={sessions.isLoading}
            rowKey={(r) => r.id}
            empty="Belum ada sesi kasir."
            columns={[
              { key: 'no', header: 'Sesi', render: (r) => <button type="button" className="font-mono text-xs underline-offset-2 hover:underline" onClick={() => setOpen(r.id)}>{r.docNo}</button> },
              { key: 't', header: 'Terminal', render: (r) => `${r.terminal.code}` },
              { key: 'c', header: 'Kasir', render: (r) => r.cashier.fullName },
              { key: 'd', header: 'Dibuka', render: (r) => formatDateTime(r.openedAt) },
              { key: 's', header: 'Penjualan', className: 'text-right', render: (r) => <span className="tabular">{r.sales} · {formatRupiah(r.salesTotal)}</span> },
              { key: 'v', header: 'Selisih', className: 'text-right', render: (r) => (r.variance ? <span className={`tabular ${Number(r.variance) === 0 ? '' : 'text-warning'}`}>{formatRupiah(r.variance)}</span> : '–') },
              { key: 'st', header: 'Status', render: (r) => <SessionBadge status={r.status} needsVerify={r.needsVerify} /> },
            ]}
          />
          {sessions.data ? <Pager page={page} pageSize={sessions.data.meta.pageSize} total={sessions.data.meta.total} onPage={setPage} /> : null}
        </>
      ) : (
        <>
          <DataTable<SaleSummaryDto>
            rows={sales.data?.data}
            loading={sales.isLoading}
            rowKey={(r) => r.id}
            empty="Belum ada struk."
            columns={[
              { key: 'no', header: 'Struk', render: (r) => <button type="button" className="font-mono text-xs underline-offset-2 hover:underline" onClick={() => setSale(r.id)}>{r.docNo}</button> },
              { key: 'w', header: 'Waktu', render: (r) => formatDateTime(r.occurredAt) },
              { key: 't', header: 'Kasir', render: (r) => `${r.cashier} · ${r.terminal}` },
              { key: 'c', header: 'Pelanggan', render: (r) => r.customer ?? 'Umum' },
              { key: 'm', header: 'Bayar', render: (r) => r.methods.map((m) => PAYMENT_METHODS[m]).join(', ') + (Number(r.creditAmount) > 0 ? ' + bon' : '') },
              { key: 'tot', header: 'Total', className: 'text-right', render: (r) => <span className="tabular">{formatRupiah(r.total)}</span> },
              { key: 'ret', header: 'Diretur', className: 'text-right', render: (r) => (Number(r.returnedAmount) > 0 ? <span className="tabular text-warning">{formatRupiah(r.returnedAmount)}</span> : '') },
            ]}
          />
          {sales.data ? <Pager page={page} pageSize={sales.data.meta.pageSize} total={sales.data.meta.total} onPage={setPage} /> : null}
        </>
      )}
      <SessionDetail
        id={open}
        onClose={() => setOpen(null)}
        onVerified={(m) => {
          setMsg(m);
          setOpen(null);
        }}
      />
      <SaleDetail id={sale} onClose={() => setSale(null)} />
    </>
  );
}

function SessionDetail({ id, onClose, onVerified }: { id: string | null; onClose: () => void; onVerified: (m: string) => void }) {
  const uid = useId();
  const qc = useQueryClient();
  const canVerify = useCan(P.posCash.manage);
  const s = useStoreSession(id);
  const moves = useQuery({ queryKey: posKeys.of('moves', { id }), queryFn: () => api<CashMoveDto[]>(`/store/sessions/${id}/moves`), enabled: !!id });
  const [note, setNote] = useState('');
  const [count, setCount] = useState<DenominationCount>({});
  const [e, setE] = useState<string | null>(null);
  return (
    <Modal open={!!id} onClose={onClose} title={s.data ? `Sesi ${s.data.docNo}` : 'Sesi'} wide>
      {s.data ? (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            {s.data.terminal.name} · {s.data.cashier.fullName} · {formatDateTime(s.data.openedAt)} – {s.data.closedAt ? formatDateTime(s.data.closedAt) : 'berjalan'}
            {s.data.journal ? ` · jurnal ${s.data.journal.entryNo}` : ''}
          </p>
          <SessionSummary s={s.data} />
          {s.data.varianceNote ? <p className="rounded-card bg-surface-2 p-3 text-sm">Catatan: {s.data.varianceNote}</p> : null}
          {moves.data?.length ? (
            <div className="space-y-1 text-sm">
              <p className="font-medium">Uang laci</p>
              {moves.data.map((m) => (
                <p key={m.id} className="flex flex-wrap justify-between gap-2 border-b border-border py-1">
                  <span>
                    {CASH_MOVE_KINDS[m.kind]}
                    {m.category ? ` · ${PETTY_CATEGORIES[m.category]}` : ''} · {m.createdBy}
                    {m.approver ? ` (PIN ${m.approver})` : ''}
                    {m.hasPhoto ? (
                      <>
                        {' · '}
                        <a className="underline" href={`/api/v1/store/moves/${m.id}/photo`} target="_blank" rel="noreferrer">
                          foto
                        </a>
                      </>
                    ) : null}
                  </span>
                  <span className="tabular">{formatRupiah(m.amount)}</span>
                </p>
              ))}
            </div>
          ) : null}
          {canVerify && s.data.status === 'OPEN' ? (
            <div className="space-y-2 rounded-card bg-surface-2 p-3">
              <p className="text-sm font-medium">Tutup paksa sesi</p>
              <p className="text-xs text-muted">Bila kasir tidak bisa menutup sesinya (PC kasir rusak, kasir pulang): hitung laci, tulis alasannya. Sesi ini nanti perlu diverifikasi.</p>
              {e ? <Alert>{e}</Alert> : null}
              <DenominationCounter idPrefix="force" value={count} onChange={setCount} />
              <Field label="Alasan" htmlFor={`${uid}-f`}>
                <Input id={`${uid}-f`} value={note} onChange={(x) => setNote(x.target.value)} />
              </Field>
              <Button
                variant="secondary"
                disabled={note.trim().length < 3}
                onClick={async () => {
                  setE(null);
                  try {
                    await api(`/store/sessions/${id}/close`, { method: 'POST', body: { count, note } });
                    await qc.invalidateQueries({ queryKey: posKeys.all });
                    onVerified(`Sesi ${s.data!.docNo} ditutup (dihitung ${formatRupiah(String(countTotal(count)))}).`);
                  } catch (x) {
                    setE(x instanceof ApiError ? x.message : 'Gagal');
                  }
                }}
              >
                Tutup paksa · dihitung {formatRupiah(String(countTotal(count)))}
              </Button>
            </div>
          ) : null}
          {canVerify && s.data.status === 'CLOSED' && s.data.needsVerify ? (
            <div className="space-y-2 rounded-card bg-warning-soft p-3">
              {e ? <Alert>{e}</Alert> : null}
              <Field label="Catatan verifikasi" htmlFor={`${uid}-n`}>
                <Input id={`${uid}-n`} value={note} onChange={(x) => setNote(x.target.value)} />
              </Field>
              <Button
                onClick={async () => {
                  setE(null);
                  try {
                    await api(`/store/sessions/${id}/verify`, { method: 'POST', body: { note: note || null } });
                    await qc.invalidateQueries({ queryKey: posKeys.all });
                    onVerified(`Sesi ${s.data!.docNo} diverifikasi.`);
                  } catch (x) {
                    setE(x instanceof ApiError ? x.message : 'Gagal');
                  }
                }}
              >
                Verifikasi selisih {formatRupiah(s.data.variance ?? '0')}
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-muted">Memuat…</p>
      )}
    </Modal>
  );
}

function SaleDetail({ id, onClose }: { id: string | null; onClose: () => void }) {
  const s = useStoreSale(id);
  return (
    <Modal open={!!id} onClose={onClose} title={s.data ? `Struk ${s.data.docNo}` : 'Struk'}>
      {s.data ? (
        <div className="space-y-3">
          <div className="rounded-card border border-border">
            <Receipt sale={s.data} />
          </div>
          <Button variant="secondary" onClick={() => window.print()}>
            Cetak ulang
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted">Memuat…</p>
      )}
    </Modal>
  );
}
