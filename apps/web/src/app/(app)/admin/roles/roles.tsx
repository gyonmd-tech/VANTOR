'use client';

import { P, PERMISSION_GROUPS, roleCodeSchema, type PermissionDto, type RoleDto } from '@vantor/contracts';
import { useId, useMemo, useState } from 'react';
import { Alert, Badge, Button, Card, Field, Input } from '@/components/ui';
import { Checkbox, Modal, PageHeader, Textarea } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { keys, useAction, usePermissions, useRoles } from '@/features/admin/api';
import { api, ApiError } from '@/lib/api';

export function Roles() {
  const canManage = useCan(P.role.manage);
  const { data, isLoading, error } = useRoles();
  const [editing, setEditing] = useState<RoleDto | 'new' | null>(null);

  return (
    <>
      <PageHeader
        title="Peran & izin"
        description="Peran adalah kumpulan izin. Peran ADMIN adalah peran sistem: selalu punya semua izin dan tidak bisa diubah."
        actions={canManage ? <Button onClick={() => setEditing('new')}>+ Tambah peran</Button> : undefined}
      />
      {error ? <Alert>{error.message}</Alert> : null}
      {isLoading ? <p className="text-sm text-muted">Memuat…</p> : null}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {data?.map((r) => (
          <Card key={r.id} className="flex flex-col p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-semibold">{r.name}</h2>
                <p className="font-mono text-xs text-muted">{r.code}</p>
              </div>
              {r.isSystem ? <Badge tone="warning">Sistem</Badge> : null}
            </div>
            {r.description ? <p className="mt-2 text-sm text-muted">{r.description}</p> : null}
            <p className="mt-2 text-sm">
              {r.permissions.length} izin · {r.userCount} pengguna
            </p>
            {canManage && !r.isSystem ? (
              <div className="mt-auto pt-3">
                <Button variant="secondary" onClick={() => setEditing(r)}>
                  Atur izin
                </Button>
              </div>
            ) : null}
          </Card>
        ))}
      </div>
      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Tambah peran' : `Izin · ${editing?.name ?? ''}`} wide>
        {editing ? <RoleEditor key={editing === 'new' ? 'new' : editing.id} role={editing === 'new' ? null : editing} onDone={() => setEditing(null)} /> : null}
      </Modal>
    </>
  );
}

/** Permission matrix grouped by module (`core.<resource>`), with a select-all per group. */
function RoleEditor({ role, onDone }: { role: RoleDto | null; onDone: () => void }) {
  const uid = useId();
  const perms = usePermissions();
  const [code, setCode] = useState(role?.code ?? '');
  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [selected, setSelected] = useState<Set<string>>(new Set(role?.permissions ?? []));
  const [error, setError] = useState<string | null>(null);

  const groups = useMemo(() => {
    const list = perms.data ?? [];
    const label = (key: string) => PERMISSION_GROUPS.find((g) => key.startsWith(`${g.module}.`))?.label ?? key.split('.').slice(0, 2).join('.');
    const map = new Map<string, PermissionDto[]>();
    for (const p of list) map.set(label(p.key), [...(map.get(label(p.key)) ?? []), p]);
    return [...map.entries()];
  }, [perms.data]);

  const save = useAction(
    (body: object) => api(role ? `/roles/${role.id}` : '/roles', { method: role ? 'PATCH' : 'POST', body }),
    [keys.roles],
  );
  const remove = useAction(() => api(`/roles/${role!.id}`, { method: 'DELETE' }), [keys.roles]);

  const toggle = (key: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(key);
    else next.delete(key);
    setSelected(next);
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!role && !roleCodeSchema.safeParse(code).success) return setError('Kode peran: huruf besar & garis bawah, contoh SALES_MANAGER.');
    if (name.trim().length < 2) return setError('Nama peran minimal 2 karakter.');
    try {
      await save.mutateAsync({ ...(role ? {} : { code }), name, description, permissions: [...selected] });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan.');
    }
  }

  async function onDelete() {
    if (!role || !window.confirm(`Hapus peran ${role.name}? Tindakan ini tidak bisa dibatalkan.`)) return;
    setError(null);
    try {
      await remove.mutateAsync(undefined);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus.');
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {error ? <Alert>{error}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kode" htmlFor={`${uid}-code`} hint={role ? 'Kode tidak bisa diubah.' : 'Contoh: SALES_MANAGER'}>
          <Input id={`${uid}-code`} value={code} disabled={!!role} onChange={(e) => setCode(e.target.value.toUpperCase())} />
        </Field>
        <Field label="Nama" htmlFor={`${uid}-name`}>
          <Input id={`${uid}-name`} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </div>
      <Field label="Deskripsi" htmlFor={`${uid}-desc`}>
        <Textarea id={`${uid}-desc`} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <div className="space-y-3">
        <p className="text-sm font-medium">Izin ({selected.size})</p>
        {perms.isLoading ? <p className="text-sm text-muted">Memuat izin…</p> : null}
        {groups.map(([group, list]) => {
          const all = list.every((p) => selected.has(p.key));
          return (
            <fieldset key={group} className="rounded-md border border-border p-3">
              <legend className="px-1 text-sm font-medium">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[var(--primary)]"
                    checked={all}
                    onChange={(e) => {
                      const next = new Set(selected);
                      for (const p of list) {
                        if (e.target.checked) next.add(p.key);
                        else next.delete(p.key);
                      }
                      setSelected(next);
                    }}
                  />
                  {group}
                </label>
              </legend>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {list.map((p) => (
                  <Checkbox
                    key={p.key}
                    checked={selected.has(p.key)}
                    onChange={(e) => toggle(p.key, e.target.checked)}
                    label={
                      <>
                        {p.description} <span className="block font-mono text-[11px] text-muted">{p.key}</span>
                      </>
                    }
                  />
                ))}
              </div>
            </fieldset>
          );
        })}
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        <Button type="submit" disabled={save.isPending}>
          Simpan peran
        </Button>
        {role ? (
          <Button type="button" variant="ghost" className="text-danger" onClick={onDelete} disabled={remove.isPending}>
            Hapus peran
          </Button>
        ) : null}
      </div>
    </form>
  );
}
