'use client';

import { CASH_MOVE_KINDS, P, PAYMENT_METHODS, PETTY_CATEGORIES, SYNC_ISSUE_KINDS, type CashMoveDto, type DenominationCount, type Paginated, type PosSessionSummaryDto, type SaleSummaryDto, type SyncIssueDto } from '@vantor/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useId, useState } from 'react';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { DataTable, Modal, Notice, PageHeader, Pager, Tabs } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { posKeys, useStoreSale, useStoreSales, useStoreSession, useStoreSessions } from '@/features/pos/api';
import { Receipt } from '@/features/pos/receipt';
import { SessionBadge, StoreFilter, useStores } from '@/features/pos/store-ui';
import { SessionSummary } from '@/features/pos/session-summary';
import { DenominationCounter, countTotal } from '@/features/pos/count';
import { api, ApiError } from '@/lib/api';
import { formatDateTime, formatRupiah } from '@/lib/format';
import { ListStrip } from '@/features/analytics/strip';

type Tab = 'sessions' | 'sales' | 'issues';

/** Drawer sessions (POS-R05: verify variances) and receipts of the stores (spec m7 P2, P8). */
export function Sessions() {
  const stores = useStores();
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>(params.get('tab') === 'issues' ? 'issues' : 'sessions');
  const [branchId, setBranchId] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const sessions = useStoreSessions({ branchId, status, page });
  const sales = useStoreSales({ branchId, q, page });
  const [issueStatus, setIssueStatus] = useState<'OPEN' | 'RESOLVED' | ''>('OPEN');
  const issues = useQuery({ queryKey: posKeys.of('issues', { branchId, issueStatus, page }), queryFn: () => api<Paginated<SyncIssueDto>>('/store/sync-issues', { query: { branchId, status: issueStatus, page } }) });
  const [issue, setIssue] = useState<SyncIssueDto | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [sale, setSale] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Sesi kasir & struk" description="Setiap kasir punya sesi laci sendiri. Selisih di atas batas diverifikasi Kepala Toko; struk bisa dicari dan dicetak ulang." />
      <ListStrip page="sessions" />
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
            { key: 'issues', label: 'Perlu dicek', count: issueStatus === 'OPEN' ? issues.data?.meta.total : undefined },
          ]}
        />
        <StoreFilter value={branchId} onChange={(v) => { setBranchId(v); setPage(1); }} stores={stores.data} />
        {tab === 'issues' ? (
          <select aria-label="Status catatan" className="h-10 rounded-field border border-border bg-surface px-3 text-sm" value={issueStatus} onChange={(e) => { setIssueStatus(e.target.value as 'OPEN' | 'RESOLVED' | ''); setPage(1); }}>
            <option value="OPEN">Belum beres</option>
            <option value="RESOLVED">Sudah beres</option>
            <option value="">Semua</option>
          </select>
        ) : tab === 'sessions' ? (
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
      {tab === 'issues' ? (
        <>
          <p className="text-sm text-muted">Transaksi dari kasir offline yang tidak cocok saat diterima server. Transaksinya tetap sah (sudah terjadi di toko); periksa lalu tandai beres dengan catatan.</p>
          <DataTable<SyncIssueDto>
            rows={issues.data?.data}
            loading={issues.isLoading}
            rowKey={(r) => r.id}
            empty="Tidak ada yang perlu dicek."
            columns={[
              { key: 'k', header: 'Jenis', render: (r) => <button type="button" className="text-left font-medium underline-offset-2 hover:underline" onClick={() => setIssue(r)}>{SYNC_ISSUE_KINDS[r.kind]}</button> },
              { key: 'd', header: 'Dokumen', render: (r) => <span className="font-mono text-xs">{r.docNo ?? '–'}</span> },
              { key: 't', header: 'Terminal · kasir', render: (r) => `${r.terminal.code} · ${r.cashier ?? '–'}` },
              { key: 'v', header: 'Terminal / server', className: 'text-right', render: (r) => (r.terminalValue || r.serverValue ? <span className="tabular text-xs">{r.terminalValue ?? '–'} / {r.serverValue ?? '–'}</span> : '–') },
              { key: 'w', header: 'Diterima', render: (r) => formatDateTime(r.createdAt) },
              { key: 's', header: 'Status', render: (r) => (r.status === 'OPEN' ? <Badge tone="warning">Perlu dicek</Badge> : <Badge tone="success">Beres</Badge>) },
            ]}
          />
          {issues.data ? <Pager page={page} pageSize={issues.data.meta.pageSize} total={issues.data.meta.total} onPage={setPage} /> : null}
        </>
      ) : tab === 'sessions' ? (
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
      <IssueDetail
        issue={issue}
        onClose={() => setIssue(null)}
        onSale={(id) => {
          setIssue(null);
          setSale(id);
        }}
        onResolved={(m) => {
          setMsg(m);
          setIssue(null);
        }}
      />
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

const ISSUE_HELP: Record<SyncIssueDto['kind'], string> = {
  PRICE_DIFF: 'Total di kasir berbeda dengan hitungan server memakai paket harga yang sama. Struk tetap memakai angka kasir (yang dibayar pelanggan). Cek label harga atau paket lama di perangkat.',
  PIN_INVALID: 'Persetujuan PIN offline tidak bisa dibuktikan: penyetuju tidak lagi berhak, PIN sudah diganti sejak paket dibuat, atau tidak ada PIN. Pastikan persetujuan memang diberikan.',
  SESSION_CLASH: 'Kasir membuka sesi offline sementara masih punya sesi terbuka di terminal lain. Tutup salah satu sesi dan cocokkan uang lacinya.',
  RETURN_EXCEEDS: 'Retur offline melebihi sisa qty struk (mungkin diretur juga di terminal lain). Cek barang dan uang yang dikembalikan.',
  NUMBER_OUT_OF_RANGE: 'Nomor struk di luar jatah terminal. Nomor tetap dipakai; cek apakah ada perangkat lain memakai identitas terminal ini.',
  PACK_EXPIRED: 'Transaksi dibuat setelah paket offline kedaluwarsa (lebih dari 24 jam tanpa sinkron).',
  REJECTED: 'Server tidak bisa menyimpan transaksi ini sama sekali (mis. hari sudah ditutup, tanda tangan tidak sah). Isinya disimpan di sini — catat manual bila perlu.',
};

/** "Perlu dicek" (POS-R18): what happened, terminal vs server figures, resolve with a note. */
function IssueDetail({ issue, onClose, onSale, onResolved }: { issue: SyncIssueDto | null; onClose: () => void; onSale: (id: string) => void; onResolved: (m: string) => void }) {
  const uid = useId();
  const qc = useQueryClient();
  const canResolve = useCan(P.posCash.manage);
  const [note, setNote] = useState('');
  const [e, setE] = useState<string | null>(null);
  return (
    <Modal open={!!issue} onClose={onClose} title={issue ? SYNC_ISSUE_KINDS[issue.kind] : ''} wide>
      {issue ? (
        <div className="space-y-3 text-sm">
          <p className="text-muted">{ISSUE_HELP[issue.kind]}</p>
          <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-1">
            <dt className="text-muted">Terminal</dt>
            <dd>{issue.terminal.code} · {issue.branch.name}</dd>
            <dt className="text-muted">Kasir</dt>
            <dd>{issue.cashier ?? '–'}</dd>
            <dt className="text-muted">Dokumen</dt>
            <dd className="font-mono text-xs">
              {issue.entityType === 'SALE' && issue.entityId ? (
                <button type="button" className="underline" onClick={() => onSale(issue.entityId!)}>
                  {issue.docNo}
                </button>
              ) : (
                (issue.docNo ?? '–')
              )}
            </dd>
            <dt className="text-muted">Angka kasir / server</dt>
            <dd className="tabular">
              {issue.terminalValue ?? '–'} / {issue.serverValue ?? '–'}
            </dd>
            {issue.detail ? (
              <>
                <dt className="text-muted">Rincian</dt>
                <dd>
                  <pre className="max-h-48 overflow-auto rounded-card bg-surface-2 p-2 text-[11px] whitespace-pre-wrap">{JSON.stringify(issue.detail, null, 1)}</pre>
                </dd>
              </>
            ) : null}
            {issue.status === 'RESOLVED' ? (
              <>
                <dt className="text-muted">Beres</dt>
                <dd>
                  {issue.resolvedBy} · {issue.resolvedAt ? formatDateTime(issue.resolvedAt) : ''} — {issue.note}
                </dd>
              </>
            ) : null}
          </dl>
          {issue.status === 'OPEN' && canResolve ? (
            <div className="space-y-2 rounded-card bg-surface-2 p-3">
              {e ? <Alert>{e}</Alert> : null}
              <Field label="Catatan penyelesaian" htmlFor={`${uid}-n`}>
                <Input id={`${uid}-n`} value={note} onChange={(x) => setNote(x.target.value)} />
              </Field>
              <Button
                disabled={note.trim().length < 3}
                onClick={async () => {
                  setE(null);
                  try {
                    await api(`/store/sync-issues/${issue.id}/resolve`, { method: 'POST', body: { note } });
                    await qc.invalidateQueries({ queryKey: posKeys.all });
                    setNote('');
                    onResolved(`${SYNC_ISSUE_KINDS[issue.kind]} ${issue.docNo ?? ''} ditandai beres.`);
                  } catch (x) {
                    setE(x instanceof ApiError ? x.message : 'Gagal');
                  }
                }}
              >
                Tandai beres
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
