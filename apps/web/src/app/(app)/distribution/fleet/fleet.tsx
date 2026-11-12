'use client';

import { EMPLOYEE_POSITIONS, P, VEHICLE_KINDS, type EmployeeDto, type EmployeePosition, type VehicleDto, type VehicleKind } from '@vantor/contracts';
import { useId, useState } from 'react';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { Checkbox, DataTable, Modal, Notice, PageHeader, Tabs } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction, useBranches } from '@/features/admin/api';
import { distKeys, useDriverUsers, useEmployees, useVehicles } from '@/features/distribution/api';
import { api, ApiError } from '@/lib/api';
import { formatQty } from '@/lib/format';

type Tab = 'vehicles' | 'crew';

/** Fleet & crew master data (spec m6 D1). */
export function Fleet() {
  const [tab, setTab] = useState<Tab>('vehicles');
  const canVehicle = useCan(P.vehicle.manage);
  const canCrew = useCan(P.employee.manage);
  const vehicles = useVehicles();
  const crew = useEmployees();
  const [vehicle, setVehicle] = useState<VehicleDto | 'new' | null>(null);
  const [employee, setEmployee] = useState<EmployeeDto | 'new' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const done = (m: string) => {
    setMessage(m);
    setVehicle(null);
    setEmployee(null);
  };
  return (
    <>
      <PageHeader
        title="Armada & kru"
        description="Kendaraan pengiriman beserta kapasitasnya, sopir dan kenek. Sopir yang punya akun bisa memakai halaman /driver di HP."
        actions={
          tab === 'vehicles' && canVehicle ? <Button onClick={() => setVehicle('new')}>+ Tambah armada</Button> : tab === 'crew' && canCrew ? <Button onClick={() => setEmployee('new')}>+ Tambah kru</Button> : undefined
        }
      />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ key: 'vehicles', label: 'Armada', count: vehicles.data?.length }, { key: 'crew', label: 'Sopir & kenek', count: crew.data?.length }]} />
      {message ? <Notice>{message}</Notice> : null}
      {vehicles.error || crew.error ? <Alert>{(vehicles.error ?? crew.error)!.message}</Alert> : null}
      {tab === 'vehicles' ? (
        <DataTable<VehicleDto>
          rows={vehicles.data}
          loading={vehicles.isLoading}
          rowKey={(r) => r.id}
          empty="Belum ada armada."
          columns={[
            { key: 'code', header: 'Kode', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
            { key: 'plate', header: 'Nomor polisi', render: (r) => <span className="font-medium">{r.plateNo}</span> },
            { key: 'kind', header: 'Jenis', render: (r) => VEHICLE_KINDS[r.kind] },
            { key: 'branch', header: 'Cabang', render: (r) => r.branch.code },
            { key: 'cap', header: 'Kapasitas', className: 'text-right', render: (r) => <span className="tabular">{formatQty(r.capacityCartons)} dus · {formatQty(r.capacityKg)} kg</span> },
            { key: 'st', header: 'Status', render: (r) => (r.isActive ? <Badge tone="success">Aktif</Badge> : <Badge tone="warning">Nonaktif</Badge>) },
            { key: 'a', header: '', render: (r) => (canVehicle ? <Button variant="ghost" aria-label={`Ubah armada ${r.code}`} onClick={() => setVehicle(r)}>Ubah</Button> : null) },
          ]}
        />
      ) : (
        <DataTable<EmployeeDto>
          rows={crew.data}
          loading={crew.isLoading}
          rowKey={(r) => r.id}
          empty="Belum ada kru."
          columns={[
            { key: 'code', header: 'Kode', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
            { key: 'name', header: 'Nama', render: (r) => <span className="font-medium">{r.name}<span className="block text-xs font-normal text-muted">{r.phone ?? 'Telepon belum diisi'}</span></span> },
            { key: 'pos', header: 'Jabatan', render: (r) => EMPLOYEE_POSITIONS[r.position] },
            { key: 'branch', header: 'Cabang', render: (r) => r.branch.code },
            { key: 'user', header: 'Akun /driver', render: (r) => (r.user ? <span className="font-mono text-xs">{r.user.username}</span> : <span className="text-muted">— (dikonfirmasi Dispatcher)</span>) },
            { key: 'st', header: 'Status', render: (r) => (r.isActive ? <Badge tone="success">Aktif</Badge> : <Badge tone="warning">Nonaktif</Badge>) },
            { key: 'a', header: '', render: (r) => (canCrew ? <Button variant="ghost" aria-label={`Ubah kru ${r.code}`} onClick={() => setEmployee(r)}>Ubah</Button> : null) },
          ]}
        />
      )}
      <Modal open={!!vehicle} onClose={() => setVehicle(null)} title={vehicle && vehicle !== 'new' ? 'Ubah armada' : 'Tambah armada'}>
        {vehicle ? <VehicleForm vehicle={vehicle === 'new' ? null : vehicle} onDone={done} /> : null}
      </Modal>
      <Modal open={!!employee} onClose={() => setEmployee(null)} title={employee && employee !== 'new' ? 'Ubah kru' : 'Tambah kru'}>
        {employee ? <EmployeeForm employee={employee === 'new' ? null : employee} onDone={done} /> : null}
      </Modal>
    </>
  );
}

function useBranchOptions() {
  const { data } = useBranches();
  return (data ?? []).filter((b) => b.isActive && b.kind !== 'STORE').map((b) => ({ value: b.id, label: b.code, description: b.name }));
}

function VehicleForm({ vehicle, onDone }: { vehicle: VehicleDto | null; onDone: (m: string) => void }) {
  const uid = useId();
  const branches = useBranchOptions();
  const [f, setF] = useState({ code: vehicle?.code ?? '', plateNo: vehicle?.plateNo ?? '', kind: (vehicle?.kind ?? 'TRUCK') as VehicleKind, branchId: vehicle?.branch.id ?? '', capacityCartons: vehicle ? String(Number(vehicle.capacityCartons)) : '', capacityKg: vehicle ? String(Number(vehicle.capacityKg)) : '', isActive: vehicle?.isActive ?? true });
  const [err, setErr] = useState<string | null>(null);
  const save = useAction((body: typeof f) => api<VehicleDto>(vehicle ? `/vehicles/${vehicle.id}` : '/vehicles', { method: vehicle ? 'PATCH' : 'POST', body }), [distKeys.all]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      const r = await save.mutateAsync(f);
      onDone(`Armada ${r.code} (${r.plateNo}) disimpan.`);
    } catch (x) {
      setErr(x instanceof ApiError ? (Object.values(x.fieldErrors)[0] ?? x.message) : 'Gagal menyimpan');
    }
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-3">
      {err ? <Alert>{err}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kode" htmlFor={`${uid}-c`}><Input id={`${uid}-c`} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="TRK-01" required /></Field>
        <Field label="Nomor polisi" htmlFor={`${uid}-p`}><Input id={`${uid}-p`} value={f.plateNo} onChange={(e) => setF({ ...f, plateNo: e.target.value.toUpperCase() })} placeholder="B 9123 KXA" required /></Field>
        <Dropdown label="Jenis" value={f.kind} onChange={(v) => setF({ ...f, kind: v as VehicleKind })} options={Object.entries(VEHICLE_KINDS).map(([value, label]) => ({ value, label }))} />
        <Dropdown label="Cabang" value={f.branchId} onChange={(v) => setF({ ...f, branchId: v })} options={branches} placeholder="Pilih cabang" />
        <Field label="Kapasitas (dus)" htmlFor={`${uid}-d`} hint="0 = tidak dicek"><Input id={`${uid}-d`} inputMode="decimal" value={f.capacityCartons} onChange={(e) => setF({ ...f, capacityCartons: e.target.value })} /></Field>
        <Field label="Kapasitas (kg)" htmlFor={`${uid}-k`} hint="0 = tidak dicek"><Input id={`${uid}-k`} inputMode="decimal" value={f.capacityKg} onChange={(e) => setF({ ...f, capacityKg: e.target.value })} /></Field>
      </div>
      <Checkbox label="Aktif" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />
      <div className="flex justify-end"><Button type="submit" disabled={save.isPending || !f.branchId}>Simpan</Button></div>
    </form>
  );
}

function EmployeeForm({ employee, onDone }: { employee: EmployeeDto | null; onDone: (m: string) => void }) {
  const uid = useId();
  const branches = useBranchOptions();
  const users = useDriverUsers(true);
  const [f, setF] = useState({ code: employee?.code ?? '', name: employee?.name ?? '', phone: employee?.phone ?? '', position: (employee?.position ?? 'DRIVER') as EmployeePosition, branchId: employee?.branch.id ?? '', userId: employee?.user?.id ?? '', isActive: employee?.isActive ?? true });
  const [err, setErr] = useState<string | null>(null);
  const save = useAction((body: typeof f) => api<EmployeeDto>(employee ? `/employees/${employee.id}` : '/employees', { method: employee ? 'PATCH' : 'POST', body }), [distKeys.all]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      const r = await save.mutateAsync({ ...f, userId: f.position === 'DRIVER' ? f.userId : '' });
      onDone(`${r.name} (${r.code}) disimpan.`);
    } catch (x) {
      setErr(x instanceof ApiError ? (Object.values(x.fieldErrors)[0] ?? x.message) : 'Gagal menyimpan');
    }
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-3">
      {err ? <Alert>{err}</Alert> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kode" htmlFor={`${uid}-c`}><Input id={`${uid}-c`} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="SPR-01" required /></Field>
        <Field label="Nama" htmlFor={`${uid}-n`}><Input id={`${uid}-n`} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></Field>
        <Field label="Telepon" htmlFor={`${uid}-t`}><Input id={`${uid}-t`} inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Dropdown label="Jabatan" value={f.position} onChange={(v) => setF({ ...f, position: v as EmployeePosition })} options={Object.entries(EMPLOYEE_POSITIONS).map(([value, label]) => ({ value, label }))} />
        <Dropdown label="Cabang" value={f.branchId} onChange={(v) => setF({ ...f, branchId: v })} options={branches} placeholder="Pilih cabang" />
        {f.position === 'DRIVER' ? (
          <Dropdown
            label="Akun untuk /driver"
            value={f.userId}
            onChange={(v) => setF({ ...f, userId: v })}
            options={[{ value: '', label: 'Tanpa akun', description: 'Dispatcher yang mengonfirmasi' }, ...(users.data ?? []).map((u) => ({ value: u.id, label: u.username, description: u.fullName }))]}
          />
        ) : null}
      </div>
      <Checkbox label="Aktif" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />
      <div className="flex justify-end"><Button type="submit" disabled={save.isPending || !f.branchId}>Simpan</Button></div>
    </form>
  );
}
