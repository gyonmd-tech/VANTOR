'use client';

import Link from 'next/link';
import { P } from '@vantor/contracts';
import { Alert, Card } from '@/components/ui';
import { DataTable, PageHeader, StatCard } from '@/components/kit';
import { useCan, useMe } from '@/features/auth/use-me';
import { useOverview } from '@/features/admin/api';
import { formatBytes, formatDateTime, formatNumber } from '@/lib/format';

/** Admin home = system analytics overview (A10). Refreshes every 30 s. */
export function Overview() {
  const canView = useCan(P.system.view);
  const me = useMe();
  const { data, error, isLoading } = useOverview();

  if (me.data && !canView) {
    return (
      <>
        <PageHeader title="Administrasi" description="Pilih menu di samping sesuai akses Anda." />
      </>
    );
  }
  if (error) return <Alert>{error.message}</Alert>;

  const maxLogin = Math.max(1, ...(data?.logins7d.map((d) => d.success + d.failed) ?? [1]));

  return (
    <>
      <PageHeader
        title="Ringkasan sistem"
        description={data ? `Diperbarui ${formatDateTime(data.generatedAt)} · otomatis tiap 30 detik` : 'Memuat…'}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Event menunggu" value={isLoading ? '…' : formatNumber(data!.outbox.pending)} hint={data?.outbox.oldestPendingAt ? `tertua ${formatDateTime(data.outbox.oldestPendingAt)}` : 'antrean kosong'} tone={data && data.outbox.pending > 50 ? 'warning' : undefined} />
        <StatCard label="Event gagal" value={isLoading ? '…' : formatNumber(data!.outbox.failed)} hint="perlu ditinjau" tone={data && data.outbox.failed > 0 ? 'danger' : undefined} />
        <StatCard label="Approval menunggu" value={isLoading ? '…' : formatNumber(data!.approvals.pending)} hint="semua cabang" />
        <StatCard label="Sesi aktif" value={isLoading ? '…' : formatNumber(data!.users.activeSessions)} hint={data ? `${data.users.active} dari ${data.users.total} user aktif` : undefined} />
      </div>

      {data && data.outbox.failed > 0 ? (
        <Alert>
          Ada {data.outbox.failed} event gagal diproses. Tutup periode akan terblokir sampai event ini diulang.{' '}
          <Link className="font-medium underline" href="/admin/system">
            Tinjau sekarang
          </Link>
        </Alert>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="p-4">
          <h2 className="mb-3 text-sm font-semibold">Login 7 hari terakhir</h2>
          <div className="flex h-36 items-end gap-2" role="img" aria-label="Grafik jumlah login berhasil dan gagal per hari">
            {data?.logins7d.map((d) => (
              <div key={d.date} className="flex h-full flex-1 flex-col items-center gap-1">
                {/* Fixed-height track so percentage bar heights resolve. */}
                <div className="flex h-28 w-full flex-col justify-end">
                  {d.failed > 0 ? <div className="w-full rounded-t bg-danger/70" style={{ height: `${(d.failed / maxLogin) * 100}%` }} title={`${d.failed} gagal`} /> : null}
                  <div className="w-full rounded-t bg-primary/80" style={{ height: `${(d.success / maxLogin) * 100}%` }} title={`${d.success} berhasil`} />
                </div>
                <span className="tabular text-[10px] text-muted">{d.date.slice(8)}</span>
              </div>
            ))}
          </div>
          <p className="mt-2 flex gap-4 text-xs text-muted">
            <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-primary/80" />berhasil {data?.logins7d.reduce((s, d) => s + d.success, 0) ?? 0}</span>
            <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-danger/70" />gagal {data?.logins7d.reduce((s, d) => s + d.failed, 0) ?? 0}</span>
          </p>
        </Card>

        <Card className="p-4">
          <h2 className="mb-1 text-sm font-semibold">Database</h2>
          <p className="mb-3 text-xs text-muted">
            PostgreSQL {data?.database.version ?? '…'} · ukuran {data ? formatBytes(data.database.sizeBytes) : '…'}
          </p>
          <DataTable
            rows={data?.database.tables.slice(0, 8)}
            loading={isLoading}
            rowKey={(t) => `${t.schema}.${t.name}`}
            columns={[
              { key: 'name', header: 'Tabel', render: (t) => <span className="font-mono text-xs">{t.schema}.{t.name}</span> },
              { key: 'rows', header: '± Baris', className: 'text-right tabular', render: (t) => formatNumber(t.approxRows) },
            ]}
          />
        </Card>
      </div>
    </>
  );
}
