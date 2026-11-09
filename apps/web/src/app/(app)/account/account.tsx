'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { changeOwnPasswordSchema, type ChangeOwnPasswordInput } from '@vantor/contracts';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Alert, Badge, Button, Card, Field, Input } from '@/components/ui';
import { Notice, PageHeader } from '@/components/kit';
import { useMe } from '@/features/auth/use-me';
import { api } from '@/lib/api';
import { applyApiError } from '@/lib/form-errors';

/** A5: own profile summary + change password (other sessions are signed out). */
export function Account() {
  const uid = useId();
  const me = useMe();
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const form = useForm<ChangeOwnPasswordInput>({ resolver: zodResolver(changeOwnPasswordSchema) });
  const e = form.formState.errors;

  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    setDone(null);
    try {
      const r = await api<{ revokedSessions: number }>('/auth/change-password', { method: 'POST', body: v });
      form.reset({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setDone(r.revokedSessions > 0 ? `Password diganti. ${r.revokedSessions} sesi di perangkat lain telah dikeluarkan.` : 'Password diganti.');
    } catch (err) {
      applyApiError(err, form.setError, setFormError);
    }
  });

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <PageHeader title="Akun saya" />
      <Card className="p-5">
        <p className="font-semibold">{me.data?.fullName ?? '…'}</p>
        <p className="font-mono text-xs text-muted">{me.data?.username}</p>
        <div className="mt-2 flex flex-wrap gap-1">
          {me.data?.roles.map((r) => (
            <Badge key={r}>{r}</Badge>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">{me.data?.permissions.length ?? 0} izin · akses {me.data?.branchIds.length ?? 0} cabang</p>
      </Card>
      <Card className="p-5">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <h2 className="font-semibold">Ganti password</h2>
          {formError ? <Alert>{formError}</Alert> : null}
          {done ? <Notice>{done}</Notice> : null}
          <Field label="Password saat ini" htmlFor={`${uid}-cur`} error={e.currentPassword?.message}>
            <Input id={`${uid}-cur`} type="password" autoComplete="current-password" {...form.register('currentPassword')} />
          </Field>
          <Field label="Password baru" htmlFor={`${uid}-new`} error={e.newPassword?.message} hint="Minimal 10 karakter, berisi huruf dan angka">
            <Input id={`${uid}-new`} type="password" autoComplete="new-password" {...form.register('newPassword')} />
          </Field>
          <Field label="Ulangi password baru" htmlFor={`${uid}-confirm`} error={e.confirmPassword?.message}>
            <Input id={`${uid}-confirm`} type="password" autoComplete="new-password" {...form.register('confirmPassword')} />
          </Field>
          <Button type="submit" disabled={form.formState.isSubmitting}>
            Ganti password
          </Button>
        </form>
      </Card>
    </div>
  );
}
