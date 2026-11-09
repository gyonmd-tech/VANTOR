'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  APPROVAL_DOC_TYPES,
  approvalRuleInputSchema,
  testApprovalSchema,
  type ApprovalDocType,
  type ApprovalRuleDto,
  type ApprovalRuleInput,
  type ApprovalRuleInputDto,
  type TestApprovalDto,
  type TestApprovalInput,
} from '@vantor/contracts';
import Link from 'next/link';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Alert, Badge, Button, Card, Field, Input, Select } from '@/components/ui';
import { Checkbox, Modal, Notice, PageHeader } from '@/components/kit';
import { keys, useAction, useBranches, useRoles, useRules } from '@/features/admin/api';
import { api, ApiError } from '@/lib/api';
import { applyApiError } from '@/lib/form-errors';
import { formatRupiah } from '@/lib/format';

export function ApprovalRules() {
  const { data, isLoading, error } = useRules();
  const [editing, setEditing] = useState<ApprovalRuleDto | 'new' | null>(null);
  const [testing, setTesting] = useState(false);

  const byType = new Map<string, ApprovalRuleDto[]>();
  for (const r of data ?? []) byType.set(r.docType, [...(byType.get(r.docType) ?? []), r]);

  return (
    <>
      <PageHeader
        title="Aturan approval"
        description="Siapa yang harus menyetujui dokumen, berdasarkan jenis, nilai minimum, dan cabang. Satu level = satu langkah persetujuan."
        actions={
          <>
            <Button variant="secondary" onClick={() => setTesting(true)}>
              Uji aturan
            </Button>
            <Button onClick={() => setEditing('new')}>+ Tambah aturan</Button>
          </>
        }
      />
      {error ? <Alert>{error.message}</Alert> : null}
      {isLoading ? <p className="text-sm text-muted">Memuat…</p> : null}
      <div className="grid gap-3 xl:grid-cols-2">
        {[...byType.entries()].map(([docType, rules]) => (
          <Card key={docType} className="p-4">
            <h2 className="font-semibold">
              {APPROVAL_DOC_TYPES[docType as ApprovalDocType] ?? docType} <span className="font-mono text-xs text-muted">{docType}</span>
            </h2>
            <ol className="mt-3 space-y-2">
              {rules.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
                  <span>
                    <Badge>Level {r.level}</Badge> <strong>{r.approverRole.name}</strong>
                    <span className="text-muted">
                      {' '}
                      · {r.minAmount === null || Number(r.minAmount) === 0 ? 'semua nilai' : `≥ ${formatRupiah(r.minAmount)}`} · {r.branch ? r.branch.code : 'semua cabang'}
                    </span>{' '}
                    {!r.isActive ? <Badge tone="warning">Nonaktif</Badge> : null}
                  </span>
                  <Button variant="ghost" onClick={() => setEditing(r)}>
                    Ubah
                  </Button>
                </li>
              ))}
            </ol>
          </Card>
        ))}
      </div>
      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Tambah aturan' : 'Ubah aturan'}>
        {editing ? <RuleForm key={editing === 'new' ? 'new' : editing.id} rule={editing === 'new' ? null : editing} onDone={() => setEditing(null)} /> : null}
      </Modal>
      <Modal open={testing} onClose={() => setTesting(false)} title="Uji aturan approval">
        {testing ? <TestForm /> : null}
      </Modal>
    </>
  );
}

function RuleForm({ rule, onDone }: { rule: ApprovalRuleDto | null; onDone: () => void }) {
  const uid = useId();
  const roles = useRoles();
  const branches = useBranches();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ApprovalRuleInput, unknown, ApprovalRuleInputDto>({
    resolver: zodResolver(approvalRuleInputSchema),
    defaultValues: rule
      ? { docType: rule.docType, level: rule.level, approverRoleId: rule.approverRole.id, minAmount: rule.minAmount ?? '', branchId: rule.branch?.id ?? '', isActive: rule.isActive }
      : { docType: 'PO', level: 1, minAmount: '', branchId: '', isActive: true },
  });
  const save = useAction((body: ApprovalRuleInputDto) => api(rule ? `/approval-rules/${rule.id}` : '/approval-rules', { method: rule ? 'PATCH' : 'POST', body }), [keys.rules]);
  const remove = useAction(() => api(`/approval-rules/${rule!.id}`, { method: 'DELETE' }), [keys.rules]);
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
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Jenis dokumen" htmlFor={`${uid}-type`}>
          <Select id={`${uid}-type`} {...form.register('docType')}>
            {Object.entries(APPROVAL_DOC_TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Level" htmlFor={`${uid}-level`} error={e.level?.message} hint="1 disetujui pertama">
          <Input id={`${uid}-level`} type="number" min={1} max={5} {...form.register('level')} />
        </Field>
      </div>
      <Field label="Peran penyetuju" htmlFor={`${uid}-role`} error={e.approverRoleId?.message}>
        <Select id={`${uid}-role`} {...form.register('approverRoleId')}>
          <option value="">Pilih peran…</option>
          {roles.data?.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nilai minimum (Rp)" htmlFor={`${uid}-min`} error={e.minAmount?.message} hint="Kosong = berlaku untuk semua dokumen">
          <Input id={`${uid}-min`} inputMode="decimal" className="tabular text-right" {...form.register('minAmount')} />
        </Field>
        <Field label="Cabang" htmlFor={`${uid}-branch`} hint="Aturan cabang menggantikan aturan umum di level yang sama">
          <Select id={`${uid}-branch`} {...form.register('branchId')}>
            <option value="">Semua cabang</option>
            {branches.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} — {b.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Checkbox label="Aktif" {...form.register('isActive')} />
      <div className="flex flex-wrap justify-between gap-2">
        <Button type="submit" disabled={form.formState.isSubmitting}>
          Simpan aturan
        </Button>
        {rule ? (
          <Button
            type="button"
            variant="ghost"
            className="text-danger"
            onClick={async () => {
              if (!window.confirm('Hapus aturan ini? Permintaan yang sedang berjalan tidak terpengaruh.')) return;
              try {
                await remove.mutateAsync(undefined);
                onDone();
              } catch (err) {
                setFormError(err instanceof ApiError ? err.message : 'Gagal menghapus.');
              }
            }}
          >
            Hapus aturan
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** "Uji aturan": submits a real TEST request so approvers can try the inbox end to end. */
function TestForm() {
  const uid = useId();
  const branches = useBranches();
  const [result, setResult] = useState<{ docNo: string; status: string; levels: number } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<TestApprovalInput, unknown, TestApprovalDto>({
    resolver: zodResolver(testApprovalSchema),
    defaultValues: { amount: '60000000', branchId: null, description: 'Uji PO pembelian minyak goreng' },
  });
  const submitTest = useAction(
    (body: TestApprovalDto) => api<{ docNo: string; status: string; levels: number }>('/approval-rules/test', { method: 'POST', body }),
    [['approvals']],
  );
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    setResult(null);
    try {
      setResult(await submitTest.mutateAsync(v));
    } catch (err) {
      applyApiError(err, form.setError, setFormError);
    }
  });
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <p className="text-sm text-muted">
        Membuat permintaan uji (jenis <span className="font-mono">TEST</span>) memakai aturan TEST. Penyetuju akan melihatnya di menu Approval.
      </p>
      {formError ? <Alert>{formError}</Alert> : null}
      {result ? (
        <Notice>
          {result.status === 'AUTO_APPROVED'
            ? `${result.docNo}: tidak ada aturan yang cocok → langsung disetujui.`
            : `${result.docNo} dikirim: ${result.levels} level persetujuan.`}{' '}
          <Link href="/approvals?box=requested" className="underline">
            Lihat pengajuan saya
          </Link>
        </Notice>
      ) : null}
      <Field label="Keterangan" htmlFor={`${uid}-desc`} error={form.formState.errors.description?.message}>
        <Input id={`${uid}-desc`} {...form.register('description')} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nilai (Rp)" htmlFor={`${uid}-amount`} error={form.formState.errors.amount?.message}>
          <Input id={`${uid}-amount`} inputMode="decimal" className="tabular text-right" {...form.register('amount')} />
        </Field>
        <Field label="Cabang" htmlFor={`${uid}-branch`}>
          <Select id={`${uid}-branch`} {...form.register('branchId', { setValueAs: (v: string) => v || null })}>
            <option value="">Tanpa cabang (pusat)</option>
            {branches.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} — {b.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Button type="submit" disabled={form.formState.isSubmitting}>
        Kirim permintaan uji
      </Button>
    </form>
  );
}
