'use client';

import clsx from 'clsx';
import { DATAHUB_ENTITIES, IMPORT_LIMITS, P, type DataHubEntity, type ImportPreviewDto, type ImportRowResultDto } from '@vantor/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, Field, Select } from '@/components/ui';
import { DataTable, Notice, PageHeader, StatCard, Tabs } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { masterKeys, useHubEntities, useHubJobs } from '@/features/master/api';
import { api, apiUpload, ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

type Tab = 'import' | 'export' | 'history';

const ACTION: Record<ImportRowResultDto['action'], { label: string; tone: 'neutral' | 'success' | 'warning' }> = {
  CREATE: { label: 'Baru', tone: 'success' },
  UPDATE: { label: 'Diubah', tone: 'warning' },
  UNCHANGED: { label: 'Tidak berubah', tone: 'neutral' },
  ERROR: { label: 'Error', tone: 'warning' },
};

/** B8: Data Hub — import with preview (all-or-nothing), export, history (ADR-011). */
export default function DataHubPage() {
  const canImport = useCan(P.datahub.import);
  const canExport = useCan(P.datahub.export);
  const [tab, setTab] = useState<Tab>('import');
  return (
    <>
      <PageHeader title="Data Hub" description="Impor dan ekspor data master dengan Excel (.xlsx) atau CSV." />
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          ...(canImport ? [{ key: 'import' as const, label: 'Impor' }] : []),
          ...(canExport ? [{ key: 'export' as const, label: 'Ekspor' }] : []),
          ...(canImport ? [{ key: 'history' as const, label: 'Riwayat impor' }] : []),
        ]}
      />
      {tab === 'import' && canImport ? <ImportTab /> : null}
      {tab === 'export' && canExport ? <ExportTab /> : null}
      {tab === 'history' && canImport ? <HistoryTab /> : null}
    </>
  );
}

function ImportTab() {
  const uid = useId();
  const qc = useQueryClient();
  const entities = useHubEntities();
  const fileRef = useRef<HTMLInputElement>(null);
  const [entity, setEntity] = useState<DataHubEntity>('products');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreviewDto | null>(null);
  const [filter, setFilter] = useState<'all' | 'ERROR' | 'changes'>('all');
  const def = entities.data?.find((e) => e.key === entity);

  async function upload() {
    const file = fileRef.current?.files?.[0];
    if (!file) return setError('Pilih file .xlsx atau .csv dulu.');
    if (file.size > IMPORT_LIMITS.maxBytes) return setError('File maksimal 5 MB.');
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const fd = new FormData();
      fd.set('entity', entity);
      fd.set('file', file);
      const p = await apiUpload<ImportPreviewDto>('/data-hub/imports', fd);
      setPreview(p);
      setFilter(p.summary.error ? 'ERROR' : 'all');
      await qc.invalidateQueries({ queryKey: masterKeys.hubJobs });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Gagal mengunggah.');
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const done = await api<ImportPreviewDto>(`/data-hub/imports/${preview.jobId}/commit`, { method: 'POST' });
      setPreview(done);
      await qc.invalidateQueries(); // master data changed everywhere
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Gagal menyimpan.');
    } finally {
      setBusy(false);
    }
  }

  const rows = preview?.rows.filter((r) => (filter === 'all' ? true : filter === 'ERROR' ? r.action === 'ERROR' : r.action === 'CREATE' || r.action === 'UPDATE'));

  return (
    <div className="space-y-4">
      <Card className="space-y-4 p-5">
        <ol className="grid gap-4 md:grid-cols-3">
          <li className="space-y-2">
            <p className="text-sm font-semibold">1. Pilih jenis data</p>
            <Field label="Jenis data" htmlFor={`${uid}-entity`}>
              <Select
                id={`${uid}-entity`}
                value={entity}
                onChange={(e) => {
                  setEntity(e.target.value as DataHubEntity);
                  setPreview(null);
                }}
              >
                {(entities.data ?? []).map((e) => (
                  <option key={e.key} value={e.key}>
                    {e.label}
                  </option>
                ))}
              </Select>
            </Field>
          </li>
          <li className="space-y-2">
            <p className="text-sm font-semibold">2. Isi template</p>
            <a href={`/api/v1/data-hub/templates/${entity}`} className="inline-flex h-9 items-center rounded-md border border-border px-3.5 text-sm font-medium hover:bg-background" download>
              Unduh template Excel
            </a>
            <p className="text-xs text-muted">Sheet &quot;petunjuk&quot; menjelaskan setiap kolom. Atau ekspor data yang ada, ubah, lalu impor kembali.</p>
          </li>
          <li className="space-y-2">
            <p className="text-sm font-semibold">3. Unggah & periksa</p>
            <input ref={fileRef} aria-label="File impor" type="file" accept=".xlsx,.csv" className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary/10 file:px-3 file:py-1.5 file:text-primary" />
            <Button onClick={upload} disabled={busy}>
              {busy && !preview ? 'Memeriksa…' : 'Unggah & pratinjau'}
            </Button>
          </li>
        </ol>
        {def ? (
          <details className="text-xs text-muted">
            <summary className="cursor-pointer">Kolom {def.label}</summary>
            <p className="mt-1 font-mono">{def.columns.map((c) => (c.required ? `${c.header}*` : c.header)).join(' · ')}</p>
          </details>
        ) : null}
      </Card>

      {error ? <Alert>{error}</Alert> : null}

      {preview ? (
        <Card className="space-y-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">
                {preview.status === 'COMMITTED' ? 'Tersimpan' : 'Pratinjau'} · {preview.fileName}
              </h2>
              <p className="text-sm text-muted">{DATAHUB_ENTITIES[preview.entity]}</p>
            </div>
            {preview.status === 'PREVIEWED' ? (
              <Button onClick={commit} disabled={!preview.canCommit || busy}>
                {busy ? 'Menyimpan…' : `Simpan ${preview.summary.create + preview.summary.update} baris`}
              </Button>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <StatCard label="Total baris" value={preview.summary.total} />
            <StatCard label="Baru" value={preview.summary.create} />
            <StatCard label="Diubah" value={preview.summary.update} />
            <StatCard label="Tidak berubah" value={preview.summary.unchanged} />
            <StatCard label="Error" value={preview.summary.error} tone={preview.summary.error ? 'danger' : undefined} />
          </div>
          {preview.status === 'COMMITTED' ? (
            <Notice>
              Semua baris tersimpan dalam satu transaksi.{preview.summary.notes?.length ? ` ${preview.summary.notes.join('; ')}.` : ''}
            </Notice>
          ) : preview.summary.error ? (
            <Alert>
              Ada {preview.summary.error} baris error. Impor bersifat semua-atau-tidak: perbaiki baris tersebut di file, lalu unggah ulang.
            </Alert>
          ) : !preview.canCommit ? (
            <Notice>Tidak ada perubahan untuk disimpan — semua data sudah sama.</Notice>
          ) : null}
          <div className="flex gap-2 text-sm">
            {(['all', 'ERROR', 'changes'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={clsx('rounded-full px-3 py-1', filter === f ? 'bg-primary/10 text-primary' : 'text-muted hover:bg-background')}
              >
                {f === 'all' ? 'Semua' : f === 'ERROR' ? `Error (${preview.summary.error})` : 'Baru & diubah'}
              </button>
            ))}
          </div>
          <DataTable
            rows={rows}
            rowKey={(r) => String(r.rowNo)}
            empty="Tidak ada baris untuk filter ini."
            columns={[
              { key: 'row', header: 'Baris', className: 'tabular', render: (r) => r.rowNo },
              { key: 'key', header: 'Kunci', render: (r) => <span className="font-mono text-xs">{r.key}</span> },
              { key: 'action', header: 'Hasil', render: (r) => <Badge tone={ACTION[r.action].tone}>{ACTION[r.action].label}</Badge> },
              {
                key: 'detail',
                header: 'Keterangan',
                render: (r) =>
                  r.errors.length ? (
                    <ul className="list-disc pl-4 text-xs text-danger">
                      {r.errors.map((e) => (
                        <li key={e}>{e}</li>
                      ))}
                    </ul>
                  ) : r.changes ? (
                    <span className="text-xs text-muted">
                      {Object.entries(r.changes)
                        .map(([k, c]) => `${k}: ${String(c.from ?? '—')} → ${String(c.to ?? '—')}`)
                        .join(' · ')}
                    </span>
                  ) : null,
              },
            ]}
          />
          {preview.summary.total > preview.rows.length ? <p className="text-xs text-muted">Menampilkan semua baris error dan 500 baris pertama lainnya.</p> : null}
        </Card>
      ) : null}
    </div>
  );
}

function ExportTab() {
  const entities = useHubEntities();
  return (
    <DataTable
      rows={entities.data}
      loading={entities.isLoading}
      rowKey={(e) => e.key}
      columns={[
        { key: 'label', header: 'Data', render: (e) => e.label },
        { key: 'cols', header: 'Kolom', render: (e) => <span className="text-xs text-muted">{e.columns.length} kolom, sama dengan template impor</span> },
        {
          key: 'dl',
          header: 'Unduh',
          render: (e) => (
            <span className="flex gap-2">
              <a className="text-sm font-medium text-primary hover:underline" href={`/api/v1/data-hub/exports/${e.key}?format=xlsx`} download>
                Excel
              </a>
              <a className="text-sm font-medium text-primary hover:underline" href={`/api/v1/data-hub/exports/${e.key}?format=csv`} download>
                CSV
              </a>
            </span>
          ),
        },
      ]}
    />
  );
}

const STATUS = { PREVIEWED: { label: 'Pratinjau', tone: 'neutral' }, COMMITTED: { label: 'Tersimpan', tone: 'success' }, FAILED: { label: 'Gagal', tone: 'warning' } } as const;

function HistoryTab() {
  const { data, isLoading } = useHubJobs();
  return (
    <DataTable
      rows={data}
      loading={isLoading}
      rowKey={(j) => j.id}
      empty="Belum ada impor."
      columns={[
        { key: 'at', header: 'Waktu', className: 'whitespace-nowrap', render: (j) => <span className="text-xs">{formatDateTime(j.createdAt)}</span> },
        { key: 'entity', header: 'Data', render: (j) => DATAHUB_ENTITIES[j.entity] },
        { key: 'file', header: 'File', render: (j) => <span className="text-xs">{j.fileName}</span> },
        { key: 'by', header: 'Oleh', render: (j) => j.createdBy },
        { key: 'sum', header: 'Ringkasan', render: (j) => <span className="text-xs tabular">{j.summary.total} baris · {j.summary.create} baru · {j.summary.update} diubah · {j.summary.error} error</span> },
        { key: 'status', header: 'Status', render: (j) => <Badge tone={STATUS[j.status].tone}>{STATUS[j.status].label}</Badge> },
      ]}
    />
  );
}
