'use client';

import clsx from 'clsx';
import { useMemo, useState } from 'react';
import type { DepartmentDto } from '@vantor/contracts';
import { useEmployees, useHrLookups, type EmployeeRow } from '../data';
import { avatarColor, initialsOf } from '../format';
import { KpiTile, PreviewBanner, Segmented } from '../ui';

type Unit = DepartmentDto & { depth: number; people: EmployeeRow[]; seats: number; head: EmployeeRow | null; children: Unit[] };
const W = 200;
const H = 78;

export function OrganisasiView() {
  const lookups = useHrLookups();
  const employees = useEmployees();
  const [sel, setSel] = useState('dp-toko');
  const [mode, setMode] = useState<'bagan' | 'daftar'>('bagan');
  const L = lookups.data;
  const emps = useMemo(() => employees.data ?? [], [employees.data]);

  const { roots, byId, layout, width, height } = useMemo(() => {
    const byId = new Map<string, Unit>();
    for (const d of L?.departments ?? []) {
      const people = emps.filter((e) => e.departmentId === d.id);
      const seats = (L?.positions ?? []).filter((p) => p.departmentId === d.id).reduce((a, p) => a + p.seats, 0);
      byId.set(d.id, { ...d, depth: 0, people, seats, head: emps.find((e) => e.id === d.headEmployeeId) ?? null, children: [] });
    }
    const roots: Unit[] = [];
    for (const u of byId.values()) {
      const p = u.parentId ? byId.get(u.parentId) : null;
      if (p) p.children.push(u);
      else roots.push(u);
    }
    const setDepth = (u: Unit, d: number) => {
      u.depth = d;
      u.children.forEach((c) => setDepth(c, d + 1));
    };
    roots.forEach((r) => setDepth(r, 0));
    // Layout: root centred on top, its children as columns, deeper levels stacked under each column.
    const layout = new Map<string, { x: number; y: number }>();
    const colGap = 28;
    const top = roots[0];
    let width = 0;
    let height = 0;
    if (top) {
      const cols = top.children;
      cols.forEach((c, i) => {
        const x = 20 + i * (W + colGap);
        layout.set(c.id, { x, y: 140 });
        let y = 140 + H + 26;
        const walk = (u: Unit, indent: number) => {
          for (const ch of u.children) {
            layout.set(ch.id, { x: x + indent, y });
            y += H + 16;
            walk(ch, indent + 22);
          }
        };
        walk(c, 30);
        height = Math.max(height, y);
      });
      width = 20 + cols.length * (W + colGap);
      layout.set(top.id, { x: Math.max(20, width / 2 - W / 2 - colGap / 2), y: 24 });
    }
    return { roots, byId, layout, width: Math.max(width, 600), height: Math.max(height + 10, 420) };
  }, [L, emps]);

  const links = useMemo(() => {
    const out: { d: string; dashed?: boolean }[] = [];
    for (const u of byId.values()) {
      if (!u.parentId) continue;
      const a = layout.get(u.parentId);
      const b = layout.get(u.id);
      if (!a || !b) continue;
      const parent = byId.get(u.parentId)!;
      if (!parent.parentId) out.push({ d: `M${a.x + W / 2} ${a.y + H} V${(a.y + H + b.y) / 2} H${b.x + W / 2} V${b.y}` });
      else out.push({ d: `M${a.x + 18} ${a.y + H} V${b.y + H / 2} H${b.x}` });
    }
    return out;
  }, [byId, layout]);

  const unit = byId.get(sel) ?? null;
  const subtree = (u: Unit): EmployeeRow[] => [...u.people, ...u.children.flatMap(subtree)];
  const total = emps.length;
  const leads = new Map<string, number>();
  for (const e of emps) if (e.supervisorId) leads.set(e.supervisorId, (leads.get(e.supervisorId) ?? 0) + 1);
  const noLead = emps.filter((e) => !e.supervisorId && e.positionName !== 'Direktur');
  const openSeats = (L?.positions ?? []).reduce((a, p) => a + Math.max(0, p.seats - emps.filter((e) => e.positionId === p.id).length), 0);
  const levels = new Set((L?.positions ?? []).map((p) => p.level)).size;

  return (
    <div className="flex min-h-0 gap-3.5 xl:h-[calc(100dvh-2rem)]">
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-auto">
            <p className="text-xs text-muted">HRD › Organisasi</p>
            <h1 className="text-[22px] leading-[30px] font-semibold">Organisasi</h1>
          </div>
          <PreviewBanner />
          <Segmented label="Tampilan organisasi" value={mode} onChange={setMode} options={[{ key: 'bagan', label: 'Bagan' }, { key: 'daftar', label: 'Daftar unit' }]} />
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          <KpiTile tone="ink" label="Departemen" value={L?.departments.length ?? '—'} footer={`${L?.branches.length ?? 0} cabang · ${Math.max(...[...byId.values()].map((u) => u.depth), 0) + 1} tingkat`} />
          <KpiTile tone="hr" label="Jabatan" value={L?.positions.length ?? '—'} footer={`dalam ${levels} level`} />
          <KpiTile tone="blue" label="Atasan" value={leads.size} footer={leads.size ? `rata-rata ${Math.round(total / leads.size)} orang per atasan` : ''} />
          <KpiTile tone="red" label="Perlu dibenahi" value={openSeats + (noLead.length ? 1 : 0)} footer={`${openSeats} kursi kosong · ${noLead.length} orang tanpa atasan`} />
        </div>

        {mode === 'bagan' ? (
          <section aria-label="Bagan organisasi" className="relative min-h-[460px] flex-1 overflow-auto rounded-tile bg-surface [background-image:radial-gradient(var(--color-border)_1px,transparent_1px)] [background-size:18px_18px]">
            <div className="relative" style={{ width, height }}>
              <svg className="absolute inset-0" width={width} height={height} aria-hidden>
                {links.map((l, i) => (
                  <path key={i} d={l.d} fill="none" stroke="var(--color-neutral-dot)" strokeWidth={1.5} />
                ))}
              </svg>
              {[...byId.values()].map((u) => {
                const p = layout.get(u.id);
                if (!p) return null;
                const open = Math.max(0, u.seats - u.people.length);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setSel(u.id)}
                    aria-pressed={sel === u.id}
                    className={clsx('absolute rounded-[14px] bg-surface px-3 py-2.5 text-left', sel === u.id ? 'shadow-[0_0_0_2px_var(--color-primary),0_10px_24px_rgb(15_20_27/0.12)]' : 'shadow-[0_1px_2px_rgb(15_20_27/0.08),0_4px_12px_rgb(15_20_27/0.06)]')}
                    style={{ left: p.x, top: p.y, width: W, borderTop: `3px solid ${u.color}` }}
                    data-testid="org-unit"
                  >
                    <span className="flex items-center gap-2">
                      <span aria-hidden className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold" style={{ background: u.head ? avatarColor(u.head.name) : 'transparent', border: u.head ? undefined : '1.5px dashed var(--color-danger)', color: u.head ? undefined : 'var(--color-danger)' }}>
                        {u.head ? initialsOf(u.head.name) : '?'}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[12.5px] font-semibold">{u.name}</span>
                        <span className="block truncate text-[11px] text-muted">{u.head ? `${u.head.name} · ${u.head.positionName}` : 'belum ada kepala unit'}</span>
                      </span>
                    </span>
                    <span className="mt-2 flex items-center gap-1.5 text-[11px]">
                      <span className="flex h-[5px] flex-1 overflow-hidden rounded-full bg-surface-2">
                        <span style={{ width: `${u.seats ? (u.people.length / u.seats) * 100 : 100}%`, background: open ? '#F2B93B' : '#7DB213' }} />
                      </span>
                      <span className="tabular font-semibold">
                        {u.people.length}/{u.seats || u.people.length}
                      </span>
                      {open ? <span className="rounded-full bg-danger-soft px-1.5 text-[10px] font-semibold text-danger">{open} kosong</span> : null}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="sticky bottom-3 left-3 ml-3 inline-flex gap-3 rounded-full bg-surface/90 px-3 py-1.5 text-[11px] text-muted">
              <span>garis = atasan unit</span>
              <span>
                <span aria-hidden className="mr-1 inline-block h-2 w-2 rounded-sm bg-danger" />
                kursi kosong
              </span>
            </p>
          </section>
        ) : (
          <section aria-label="Daftar unit" className="flex-1 overflow-auto rounded-tile bg-surface p-2">
            <table className="w-full text-[13px]">
              <thead className="text-left text-[11px] font-semibold text-muted">
                <tr>
                  <th className="px-3 py-2">UNIT</th>
                  <th className="px-3 py-2">KEPALA</th>
                  <th className="px-3 py-2 text-right">ORANG</th>
                  <th className="px-3 py-2 text-right">KOSONG</th>
                </tr>
              </thead>
              <tbody>
                {roots.flatMap(function rows(u: Unit): React.ReactNode[] {
                  return [
                    <tr key={u.id} onClick={() => setSel(u.id)} className={clsx('cursor-pointer border-t border-surface-2', sel === u.id && 'bg-lime-tint')}>
                      <td className="px-3 py-2" style={{ paddingLeft: 12 + u.depth * 20 }}>
                        <span aria-hidden className="mr-2 inline-block h-2 w-2 rounded-sm" style={{ background: u.color }} />
                        {u.name}
                      </td>
                      <td className="px-3 py-2">{u.head?.name ?? <span className="text-danger">belum ada</span>}</td>
                      <td className="tabular px-3 py-2 text-right">{u.people.length}</td>
                      <td className="tabular px-3 py-2 text-right">{Math.max(0, u.seats - u.people.length) || '—'}</td>
                    </tr>,
                    ...u.children.flatMap(rows),
                  ];
                })}
              </tbody>
            </table>
          </section>
        )}
      </div>

      {unit ? <UnitPanel unit={unit} all={subtree(unit)} leads={leads} /> : null}
    </div>
  );
}

function UnitPanel({ unit, all, leads }: { unit: Unit; all: EmployeeRow[]; leads: Map<string, number> }) {
  const lookups = useHrLookups();
  const positions = (lookups.data?.positions ?? []).filter((p) => p.departmentId === unit.id);
  const unitLeads = [...new Set(unit.people.map((e) => e.supervisorId).filter(Boolean) as string[])]
    .map((id) => all.find((e) => e.id === id) ?? null)
    .filter(Boolean) as EmployeeRow[];
  const leadRows = (unitLeads.length ? unitLeads : unit.head ? [unit.head] : []).slice(0, 4);
  const branches = [...new Set(unit.people.map((e) => e.branchCode))];
  const open = positions.reduce((a, p) => a + Math.max(0, p.seats - unit.people.filter((e) => e.positionId === p.id).length), 0);
  const parent = lookups.data?.departments.find((d) => d.id === unit.parentId);
  return (
    <aside aria-label="Detail unit" className="fixed inset-y-3 right-3 z-40 flex w-[min(360px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-panel border border-border bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.06)] xl:static xl:z-auto xl:w-[360px] xl:shrink-0">
      <div className="border-b border-surface-2 p-[18px]" style={{ background: `${unit.color}1F` }}>
        <p className="text-[11px] text-muted">{parent ? `${parent.name} › ${unit.name}` : 'puncak organisasi'}</p>
        <h2 className="text-lg font-semibold" data-testid="unit-name">
          {unit.name}
        </h2>
        <div className="mt-2 flex gap-3.5 text-xs">
          <span>
            <b className="text-base">{unit.people.length}</b> <span className="text-muted">orang</span>
          </span>
          <span>
            <b className="text-base">{positions.length}</b> <span className="text-muted">jabatan</span>
          </span>
          <span>
            <b className={clsx('text-base', open && 'text-danger')}>{open}</b> <span className="text-muted">kosong</span>
          </span>
          {branches.length > 1 ? <span className="text-muted">{branches.join(' · ')}</span> : null}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-[18px] py-3.5">
        <div>
          <p className="mb-2 text-[11px] font-semibold text-muted">ATASAN &amp; CAKUPAN</p>
          {leadRows.length ? (
            leadRows.map((l, i) => (
              <div key={l.id} className="mb-1.5 flex items-center gap-2.5 rounded-xl bg-background px-2.5 py-2">
                <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-semibold" style={{ background: avatarColor(l.name) }}>
                  {initialsOf(l.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{l.name}</span>
                  <span className="block text-[11px] text-muted">
                    {l.positionName} · {leads.get(l.id) ?? 0} orang
                  </span>
                </span>
                <span className={clsx('rounded-full px-2 py-0.5 text-[10.5px] font-semibold', i === 0 ? 'bg-primary text-primary-foreground' : 'bg-ai-soft text-ai-ink')}>{i === 0 ? 'utama' : 'atasan'}</span>
              </div>
            ))
          ) : (
            <p className="rounded-xl bg-warning-soft px-3 py-2 text-[12.5px] text-warning">Unit ini belum punya atasan — pengajuan cuti anggotanya langsung masuk ke HR.</p>
          )}
          <p className="text-[11.5px] leading-4 text-muted">Atasan melihat jadwal, absen, dan pengajuan orang dalam cakupannya — tanpa data pribadi.</p>
        </div>
        <div>
          <p className="mb-1 text-[11px] font-semibold text-muted">JABATAN DI UNIT INI</p>
          {positions.length === 0 ? <p className="text-xs text-muted">Belum ada jabatan.</p> : null}
          {positions.map((p) => {
            const have = unit.people.filter((e) => e.positionId === p.id).length;
            return (
              <div key={p.id} className="grid grid-cols-[1fr_auto_56px] items-center gap-2 border-t border-surface-2 py-1.5 text-[13px]">
                <span>
                  <span className="block font-medium">{p.name}</span>
                  <span className="block text-[11px] text-muted">level {p.level}</span>
                </span>
                <span className="flex gap-0.5" aria-hidden>
                  {Array.from({ length: Math.min(p.seats, 8) }, (_, i) => (
                    <span key={i} className={clsx('h-3.5 w-[7px] rounded-[2px]', i < have ? 'bg-accent-hover' : 'border-[1.5px] border-dashed border-danger')} />
                  ))}
                </span>
                <span className={clsx('tabular text-right font-semibold', have < p.seats && 'text-danger')}>
                  {have}/{p.seats}
                </span>
              </div>
            );
          })}
        </div>
        {open ? <p className="rounded-xl bg-warning-soft px-3 py-2.5 text-[12.5px] leading-[18px] text-warning">{open} kursi kosong di unit ini. Rekrutmen tersambung di HRD-3; untuk sekarang, isi lewat Karyawan baru.</p> : null}
      </div>
    </aside>
  );
}
