'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  P,
  createUserSchema,
  resetPasswordSchema,
  type BranchDto,
  type CreateUserDto,
  type CreateUserInput,
  type ResetPasswordInput,
  type RoleDto,
  type UserDto,
} from '@vantor/contracts';
import { useId, useState } from 'react';
import { Controller, useForm, type Control, type FieldPath, type FieldValues } from 'react-hook-form';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { Checkbox, DataTable, Modal, Notice, PageHeader, Pager, SearchInput } from '@/components/kit';
import { useCan, useMe } from '@/features/auth/use-me';
import { useAction, useBranches, useRoles, useUsers } from '@/features/admin/api';
import { api } from '@/lib/api';
import { applyApiError } from '@/lib/form-errors';
import { formatDateTime } from '@/lib/format';

export function Users() {
  const canManage = useCan(P.user.manage);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const { data, isLoading, error } = useUsers({ q: q || undefined, page, isActive: status || undefined });
  const roles = useRoles();
  const branches = useBranches();
  const [editing, setEditing] = useState<UserDto | 'new' | null>(null);

  return (
    <>
      <PageHeader
        title="Pengguna"
        description="Akun, peran, dan akses cabang. Menonaktifkan pengguna langsung mengeluarkannya dari semua perangkat."
        actions={canManage ? <Button onClick={() => setEditing('new')}>+ Tambah pengguna</Button> : undefined}
      />
      <div className="flex flex-wrap gap-2">
        <SearchInput label="Cari pengguna" placeholder="Cari nama atau username…" className="max-w-sm flex-1 basis-60" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <Dropdown
          label="Status pengguna"
          variant="filter"
          prefix="Status"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={[
            { value: '', label: 'Semua' },
            { value: 'true', label: 'Aktif' },
            { value: 'false', label: 'Nonaktif' },
          ]}
        />
      </div>
      {error ? <Alert>{error.message}</Alert> : null}
      <DataTable
        rows={data?.data}
        loading={isLoading}
        rowKey={(u) => u.id}
        columns={[
          {
            key: 'name',
            header: 'Pengguna',
            render: (u) => (
              <div>
                {canManage ? (
                  <button type="button" className="text-left font-medium text-primary hover:underline" onClick={() => setEditing(u)}>
                    {u.fullName}
                  </button>
                ) : (
                  <span className="font-medium">{u.fullName}</span>
                )}
                <p className="font-mono text-xs text-muted">{u.username}</p>
              </div>
            ),
          },
          { key: 'roles', header: 'Peran', render: (u) => <div className="flex flex-wrap gap-1">{u.roles.map((r) => <Badge key={r.id}>{r.name}</Badge>)}</div> },
          { key: 'branches', header: 'Cabang', render: (u) => <span className="text-xs text-muted">{u.branches.map((b) => b.code).join(', ') || '—'}</span> },
          { key: 'login', header: 'Login terakhir', className: 'whitespace-nowrap', render: (u) => <span className="text-xs">{formatDateTime(u.lastLoginAt)}</span> },
          { key: 'status', header: 'Status', render: (u) => (u.isActive ? <Badge tone="success">Aktif</Badge> : <Badge tone="warning">Nonaktif</Badge>) },
        ]}
      />
      {data ? <Pager page={page} pageSize={data.meta.pageSize} total={data.meta.total} onPage={setPage} /> : null}

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Tambah pengguna' : 'Ubah pengguna'} wide>
        {editing === 'new' ? (
          <CreateUser roles={roles.data ?? []} branches={branches.data ?? []} onDone={() => setEditing(null)} />
        ) : editing ? (
          <EditUser key={editing.id} user={editing} roles={roles.data ?? []} branches={branches.data ?? []} onDone={() => setEditing(null)} />
        ) : null}
      </Modal>
    </>
  );
}

/** Checkbox list bound to a string[] form field. */
function CheckList<T extends FieldValues>({ control, name, options, label, error }: { control: Control<T>; name: FieldPath<T>; options: { id: string; label: string }[]; label: string; error?: string }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">{label}</legend>
      <Controller
        control={control}
        name={name}
        render={({ field }) => {
          const value = (field.value as string[] | undefined) ?? [];
          return (
            <div className="grid max-h-48 gap-1.5 overflow-y-auto rounded-card border border-border p-2 sm:grid-cols-2">
              {options.map((o) => (
                <Checkbox
                  key={o.id}
                  label={o.label}
                  checked={value.includes(o.id)}
                  onChange={(e) => field.onChange(e.target.checked ? [...value, o.id] : value.filter((v) => v !== o.id))}
                />
              ))}
            </div>
          );
        }}
      />
      {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
    </fieldset>
  );
}

const roleOptions = (roles: RoleDto[]) => roles.map((r) => ({ id: r.id, label: r.name }));
const branchOptions = (branches: BranchDto[]) => branches.map((b) => ({ id: b.id, label: `${b.code} — ${b.name}` }));

function CreateUser({ roles, branches, onDone }: { roles: RoleDto[]; branches: BranchDto[]; onDone: () => void }) {
  const uid = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<CreateUserInput, unknown, CreateUserDto>({ resolver: zodResolver(createUserSchema), defaultValues: { roleIds: [], branchIds: [] } });
  const create = useAction((body: CreateUserDto) => api('/users', { method: 'POST', body }), [['users']]);
  const e = form.formState.errors;
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      await create.mutateAsync(v);
      onDone();
    } catch (err) {
      applyApiError(err, form.setError, setFormError);
    }
  });
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {formError ? <Alert>{formError}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nama lengkap" htmlFor={`${uid}-name`} error={e.fullName?.message}>
          <Input id={`${uid}-name`} {...form.register('fullName')} />
        </Field>
        <Field label="Username" htmlFor={`${uid}-username`} error={e.username?.message} hint="huruf kecil, contoh: budi.santoso">
          <Input id={`${uid}-username`} autoComplete="off" {...form.register('username')} />
        </Field>
      </div>
      <Field label="Password awal" htmlFor={`${uid}-pw`} error={e.password?.message} hint="Minimal 10 karakter, huruf dan angka. Minta pengguna menggantinya setelah login.">
        <Input id={`${uid}-pw`} type="password" autoComplete="new-password" {...form.register('password')} />
      </Field>
      <CheckList control={form.control} name="roleIds" label="Peran" options={roleOptions(roles)} error={e.roleIds?.message} />
      <CheckList control={form.control} name="branchIds" label="Akses cabang" options={branchOptions(branches)} error={e.branchIds?.message} />
      <Button type="submit" disabled={form.formState.isSubmitting}>
        Simpan pengguna
      </Button>
    </form>
  );
}

type EditValues = { fullName: string; isActive: boolean; roleIds: string[]; branchIds: string[] };

function EditUser({ user, roles, branches, onDone }: { user: UserDto; roles: RoleDto[]; branches: BranchDto[]; onDone: () => void }) {
  const uid = useId();
  const me = useMe();
  const isSelf = me.data?.id === user.id;
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<EditValues>({
    defaultValues: { fullName: user.fullName, isActive: user.isActive, roleIds: user.roles.map((r) => r.id), branchIds: user.branches.map((b) => b.id) },
  });
  const save = useAction((body: EditValues) => api(`/users/${user.id}`, { method: 'PATCH', body }), [['users']]);
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    if (v.roleIds.length === 0) return form.setError('roleIds', { message: 'Pilih minimal satu peran' });
    try {
      await save.mutateAsync(v);
      onDone();
    } catch (err) {
      applyApiError(err, form.setError, setFormError);
    }
  });
  return (
    <div className="space-y-6">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {formError ? <Alert>{formError}</Alert> : null}
        <p className="text-sm text-muted">
          Username <span className="font-mono">{user.username}</span> · {user.activeSessions} sesi aktif · login terakhir {formatDateTime(user.lastLoginAt)}
        </p>
        <Field label="Nama lengkap" htmlFor={`${uid}-name`} error={form.formState.errors.fullName?.message}>
          <Input id={`${uid}-name`} {...form.register('fullName', { required: 'Wajib diisi', minLength: { value: 2, message: 'Minimal 2 karakter' } })} />
        </Field>
        <Checkbox label={isSelf ? 'Aktif (Anda tidak bisa menonaktifkan akun sendiri)' : 'Aktif — matikan untuk memblokir login dan mengeluarkan semua sesinya'} disabled={isSelf} {...form.register('isActive')} />
        <CheckList control={form.control} name="roleIds" label="Peran" options={roleOptions(roles)} error={form.formState.errors.roleIds?.message} />
        <CheckList control={form.control} name="branchIds" label="Akses cabang" options={branchOptions(branches)} />
        <Button type="submit" disabled={form.formState.isSubmitting}>
          Simpan perubahan
        </Button>
      </form>
      <ResetPassword userId={user.id} />
    </div>
  );
}

function ResetPassword({ userId }: { userId: string }) {
  const uid = useId();
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ResetPasswordInput>({ resolver: zodResolver(resetPasswordSchema) });
  const reset = useAction((body: ResetPasswordInput) => api(`/users/${userId}/reset-password`, { method: 'POST', body }), [['users']]);
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    setDone(false);
    try {
      await reset.mutateAsync(v);
      form.reset({ password: '' });
      setDone(true);
    } catch (err) {
      applyApiError(err, form.setError, setFormError);
    }
  });
  return (
    <form onSubmit={submit} className="space-y-3 rounded-md border border-border p-3" noValidate>
      <p className="text-sm font-medium">Reset password</p>
      <p className="text-xs text-muted">Semua sesi pengguna ini akan dicabut; ia harus login lagi dengan password baru.</p>
      {formError ? <Alert>{formError}</Alert> : null}
      {done ? <Notice>Password direset dan sesi dicabut.</Notice> : null}
      <Field label="Password baru" htmlFor={`${uid}-newpw`} error={form.formState.errors.password?.message}>
        <Input id={`${uid}-newpw`} type="password" autoComplete="new-password" {...form.register('password')} />
      </Field>
      <Button type="submit" variant="secondary" disabled={form.formState.isSubmitting}>
        Reset password
      </Button>
    </form>
  );
}

