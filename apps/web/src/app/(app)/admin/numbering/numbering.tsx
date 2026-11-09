'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  RESET_PERIODS,
  updateDocumentFormatSchema,
  type DocumentFormatDto,
  type UpdateDocumentFormatDto,
  type UpdateDocumentFormatInput,
} from '@vantor/contracts';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { DataTable, Modal, PageHeader } from '@/components/kit';
import { keys, useAction, useFormats } from '@/features/admin/api';
import { api } from '@/lib/api';
import { applyApiError } from '@/lib/form-errors';

const RESET_LABEL: Record<(typeof RESET_PERIODS)[number], string> = { MONTHLY: 'Tiap bulan', YEARLY: 'Tiap tahun', NEVER: 'Tidak pernah' };

export function Numbering() {
  const { data, isLoading, error } = useFormats();
  const [editing, setEditing] = useState<DocumentFormatDto | null>(null);
  return (
    <>
      <PageHeader
        title="Penomoran dokumen"
        description="Nomor diberikan saat dokumen diajukan, berurutan tanpa celah per jenis, cabang, dan periode."
      />
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable
        rows={data}
        loading={isLoading}
        rowKey={(f) => f.docType}
        columns={[
          { key: 'type', header: 'Jenis', render: (f) => <span className="font-mono text-xs">{f.docType}</span> },
          { key: 'name', header: 'Dokumen', render: (f) => f.name },
          { key: 'pattern', header: 'Format', render: (f) => <span className="font-mono text-xs">{f.pattern}</span> },
          { key: 'reset', header: 'Reset', render: (f) => RESET_LABEL[f.resetPeriod] },
          { key: 'preview', header: 'Nomor berikutnya', render: (f) => <span className="font-mono text-xs text-primary">{f.preview}</span> },
          { key: 'edit', header: '', render: (f) => <Button variant="ghost" onClick={() => setEditing(f)} aria-label={`Ubah format ${f.docType}`}>Ubah</Button> },
        ]}
      />
      <Modal open={!!editing} onClose={() => setEditing(null)} title={`Format nomor · ${editing?.docType ?? ''}`}>
        {editing ? <FormatForm key={editing.docType} format={editing} onDone={() => setEditing(null)} /> : null}
      </Modal>
    </>
  );
}

function FormatForm({ format, onDone }: { format: DocumentFormatDto; onDone: () => void }) {
  const uid = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<UpdateDocumentFormatInput, unknown, UpdateDocumentFormatDto>({
    resolver: zodResolver(updateDocumentFormatSchema),
    defaultValues: { name: format.name, pattern: format.pattern, resetPeriod: format.resetPeriod },
  });
  const save = useAction((body: UpdateDocumentFormatDto) => api(`/document-formats/${format.docType}`, { method: 'PUT', body }), [keys.formats]);
  const e = form.formState.errors;
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      await save.mutateAsync(v);
      onDone();
    } catch (err) {
      applyApiError(err, form.setError, setFormError);
    }
  });
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {formError ? <Alert>{formError}</Alert> : null}
      <Field label="Nama dokumen" htmlFor={`${uid}-name`} error={e.name?.message}>
        <Input id={`${uid}-name`} {...form.register('name')} />
      </Field>
      <Field label="Format" htmlFor={`${uid}-pattern`} error={e.pattern?.message} hint="Token: {TYPE} {BRANCH} {YYYY} {YY} {MM} {SEQ:n} — wajib tepat satu {SEQ:n}">
        <Input id={`${uid}-pattern`} className="font-mono" {...form.register('pattern')} />
      </Field>
      <Field label="Nomor urut mulai lagi" htmlFor={`${uid}-reset`}>
        <Select id={`${uid}-reset`} {...form.register('resetPeriod')}>
          {RESET_PERIODS.map((r) => (
            <option key={r} value={r}>
              {RESET_LABEL[r]}
            </option>
          ))}
        </Select>
      </Field>
      <Alert>Mengubah format tidak mengubah nomor dokumen yang sudah terbit. Pastikan format baru tetap unik per periode.</Alert>
      <Button type="submit" disabled={form.formState.isSubmitting}>
        Simpan format
      </Button>
    </form>
  );
}
