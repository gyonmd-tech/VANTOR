'use client';

import clsx from 'clsx';
import { useState } from 'react';
import { activeDependents, MODULE_BY_ID, MODULE_GROUPS, MODULES, missingRequirements, moduleOfPermission, P, WORKSPACES, type ModuleChangeDto, type ModuleDef, type ModuleGroup, type ModuleId } from '@vantor/contracts';
import { Button } from '@/components/ui';
import { WorkspaceGlyph } from '@/features/workspace/workspace';
import { Switch } from '@/features/hr/ui';
import { ABSENSI_PAGES, ACCOUNTING_PAGES, ADMIN_PAGES, ANALYTICS_PAGES, DISTRIBUTION_PAGES, HRD_PAGES, INVENTORY_PAGES, PURCHASING_PAGES, SALES_PAGES, STORE_PAGES } from '@/features/shell/nav';
import { useCompanyModules, useSetModules } from '@/features/admin/modules/api';
import { useCan } from '@/features/auth/use-me';

const ALL_PAGES = [...INVENTORY_PAGES, ...PURCHASING_PAGES, ...SALES_PAGES, ...DISTRIBUTION_PAGES, ...STORE_PAGES, ...ACCOUNTING_PAGES, ...ANALYTICS_PAGES, ...HRD_PAGES, ...ABSENSI_PAGES, ...ADMIN_PAGES];
/** Menu items that are a single link rather than a group of pages. */
const SINGLE: Partial<Record<ModuleId, string[]>> = { kasir: ['Kasir'], kantor: ['Kantor 3D'], asisten: ['Asisten AI'] };
const menusOf = (id: ModuleId) => [...(SINGLE[id] ?? []), ...ALL_PAGES.filter((p) => p.perm && moduleOfPermission(p.perm) === id).map((p) => p.label)];
const names = (ids: ModuleId[]) => ids.map((i) => MODULE_BY_ID[i].name).join(', ');
const wsOf = (m: ModuleDef) => WORKSPACES.find((w) => w.id === m.workspaces[0]);
const when = (iso: string) => new Date(iso).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(':', '.');

export function Modules() {
  const data = useCompanyModules();
  const set = useSetModules();
  const canManage = useCan(P.module.manage);
  const off = (data.data?.modules ?? []).filter((m) => !m.enabled).map((m) => m.id);
  const history = data.data?.history ?? [];
  const isOn = (m: ModuleId) => !off.includes(m);
  const [selected, setSelected] = useState<ModuleId>('hrd');
  const [notice, setNotice] = useState<string | null>(null);
  const onCount = MODULES.length - off.length;
  const C = 2 * Math.PI * 14;
  const apply = (on: ModuleId[], offIds: ModuleId[]) => {
    setNotice(null);
    set.mutate(
      { on, off: offIds },
      { onSuccess: () => setNotice(on.length ? `${names(on)} dinyalakan untuk semua orang — ruang kerja & menunya muncul lagi.` : `${names(offIds)} dimatikan untuk semua orang — ruang kerja & menunya disembunyikan. Datanya tetap tersimpan.`) },
    );
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">Administrasi › Modul</p>
          <h1 className="text-[22px] leading-[30px] font-semibold">Modul perusahaan</h1>
          <p className="text-[13px] text-muted">Nyalakan yang dipakai saja. Mematikan modul hanya menyembunyikannya — datanya tetap aman dan kembali utuh.</p>
        </div>
        <div className="flex h-11 items-center gap-2.5 rounded-full bg-surface pr-4 pl-1.5" data-testid="modules-count">
          <svg width="34" height="34" viewBox="0 0 36 36" aria-hidden>
            <circle cx="18" cy="18" r="14" fill="none" stroke="var(--color-surface-2)" strokeWidth="5" />
            <circle cx="18" cy="18" r="14" fill="none" stroke="#7DB213" strokeWidth="5" strokeLinecap="round" strokeDasharray={`${((onCount / MODULES.length) * C).toFixed(1)} ${C.toFixed(1)}`} transform="rotate(-90 18 18)" />
          </svg>
          <span>
            <span className="block text-[13px] font-semibold">
              {onCount} dari {MODULES.length} aktif
            </span>
            <span className="block text-[11px] text-muted">{off.length ? `mati: ${names(off)}` : 'semua menyala'}</span>
          </span>
        </div>
        {off.length ? (
          <Button variant="ghost" disabled={!canManage || set.isPending} onClick={() => apply(off, [])}>
            Nyalakan semua
          </Button>
        ) : null}
      </div>
      {!canManage ? (
        <p className="rounded-card bg-surface-2 px-4 py-2.5 text-[13px] text-muted" data-testid="modules-readonly">
          Kamu bisa melihat modul, tapi yang menyalakan atau mematikan hanya Admin.
        </p>
      ) : null}
      {set.error ? (
        <p role="alert" className="rounded-card bg-danger-soft px-4 py-2.5 text-[13px] text-danger">
          {(set.error as Error).message}
        </p>
      ) : null}
      {data.error ? (
        <p role="alert" className="rounded-card bg-danger-soft px-4 py-2.5 text-[13px] text-danger">
          Daftar modul belum bisa dimuat: {(data.error as Error).message}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-card bg-success-soft px-4 py-2.5 text-[13px] text-success">
          {notice}
        </p>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3.5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-4">
          {(Object.keys(MODULE_GROUPS) as ModuleGroup[]).map((g) => (
            <section key={g} aria-label={MODULE_GROUPS[g].name}>
              <p className="mx-0.5 mb-2 text-[13px]">
                <b className="font-semibold">{MODULE_GROUPS[g].name}</b> <span className="text-xs text-muted">{MODULE_GROUPS[g].description}</span>
              </p>
              <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {MODULES.filter((m) => m.group === g).map((m) => (
                  <ModuleCard key={m.id} m={m} isOn={isOn} readOnly={!canManage || set.isPending || !data.data} active={selected === m.id} onSelect={() => (setSelected(m.id), setNotice(null))} onToggle={(v) => (setSelected(m.id), v ? apply([m.id], []) : apply([], [m.id]))} />
                ))}
              </div>
            </section>
          ))}
        </div>
        <Detail m={MODULE_BY_ID[selected]} isOn={isOn} onApply={apply} history={history} readOnly={!canManage || set.isPending} />
      </div>
    </div>
  );
}

function ModuleCard({ m, isOn, active, readOnly, onSelect, onToggle }: { m: ModuleDef; isOn: (id: ModuleId) => boolean; active: boolean; readOnly: boolean; onSelect: () => void; onToggle: (on: boolean) => void }) {
  const on = isOn(m.id);
  const usedBy = activeDependents(m.id, isOn);
  const missing = missingRequirements(m.id, isOn);
  const lockedOff = on && usedBy.length > 0;
  const lockedOn = !on && missing.length > 0;
  const locked = lockedOff || lockedOn;
  const ws = wsOf(m);
  const menus = menusOf(m.id).length;
  const foot = !on ? (lockedOn ? `Nyalakan ${names(missing)} dulu` : 'Mati · data tetap tersimpan') : lockedOff ? `Dipakai ${names(usedBy)} — tidak bisa dimatikan` : m.requires.length ? `Butuh ${names(m.requires)} · ${menus} menu` : `${menus} menu`;
  return (
    <div role="group" aria-label={m.name} onClick={onSelect} className={clsx('flex cursor-pointer flex-col gap-2.5 rounded-[18px] p-3.5', on ? 'bg-surface' : 'bg-surface/60', active ? 'shadow-[0_0_0_2px_var(--color-foreground),0_8px_20px_rgb(15_20_27/0.08)]' : 'shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.06)]')} data-testid="module-card">
      <div className="flex items-center gap-3">
        <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px]" style={{ background: on ? m.color : 'var(--color-border)', color: on ? (ws?.ink ?? '#fff') : '#fff' }}>
          {ws ? <WorkspaceGlyph icon={ws.icon} size={20} /> : null}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-sm font-semibold">
            {m.name}
            {m.isNew ? <span className="rounded-full bg-accent px-1.5 py-px text-[10.5px] font-semibold text-accent-foreground">Baru</span> : null}
          </span>
          <span className="line-clamp-2 block text-xs leading-4 text-muted">{m.description}</span>
        </span>
        <span onClick={locked || readOnly ? undefined : (e) => e.stopPropagation()}>
          <Switch checked={on} disabled={locked || readOnly} onChange={onToggle} label={`${m.name} ${on ? 'aktif' : 'mati'}`} />
        </span>
      </div>
      <p className={clsx('border-t border-surface-2 pt-2 text-[11.5px]', lockedOn ? 'font-medium text-warning' : 'text-muted')} data-testid="module-foot">
        {foot}
      </p>
    </div>
  );
}

function Detail({ m, isOn, onApply, history, readOnly }: { m: ModuleDef; isOn: (id: ModuleId) => boolean; onApply: (on: ModuleId[], off: ModuleId[]) => void; history: ModuleChangeDto[]; readOnly: boolean }) {
  const on = isOn(m.id);
  const ws = wsOf(m);
  const menus = menusOf(m.id);
  const usedBy = MODULES.filter((x) => x.requires.includes(m.id)).map((x) => x.id);
  const blockers = activeDependents(m.id, isOn);
  const missing = missingRequirements(m.id, isOn);
  const items: { k: 'hide' | 'show' | 'safe'; t: string }[] = [
    { k: on ? 'hide' : 'show', t: `Ruang kerja ${ws?.name ?? m.name} ${on ? 'disembunyikan dari pilihan ruang kerja & halaman awal' : 'muncul lagi'}` },
    { k: on ? 'hide' : 'show', t: `${menus.length} menu ${on ? 'disembunyikan' : 'muncul lagi'}: ${menus.join(', ')}` },
    { k: on ? 'hide' : 'show', t: on ? 'Asisten AI berhenti menjawab dari data modul ini; perannya hilang dari Kantor 3D' : 'Asisten AI & Kantor 3D memakai modul ini lagi' },
    { k: 'safe', t: on ? 'Datanya tetap tersimpan — tidak ada yang dihapus' : 'Data lama kembali seperti saat dimatikan' },
  ];
  const SYM = { hide: ['−', '#D93A3A'], show: ['+', '#1A8147'], safe: ['✓', '#1A8147'] } as const;
  const log = history.filter((l) => l.module === m.id).slice(0, 6);
  const chip = (id: ModuleId) => {
    const x = MODULE_BY_ID[id];
    return (
      <span key={id} className={clsx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-semibold', !isOn(id) && 'bg-surface-2 text-muted line-through')} style={isOn(id) ? { background: `${x.color}1F` } : undefined}>
        <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: isOn(id) ? x.color : 'var(--color-muted)' }} />
        {x.name}
      </span>
    );
  };
  return (
    <aside aria-label="Detail modul" className="flex flex-col overflow-hidden rounded-panel border border-border bg-surface shadow-[0_1px_2px_rgb(15_20_27/0.06),0_4px_12px_rgb(15_20_27/0.06)] lg:sticky lg:top-4" data-testid="impact">
      <div className="p-5" style={{ background: `${m.color}17` }}>
        <span aria-hidden className="flex h-[52px] w-[52px] items-center justify-center rounded-2xl" style={{ background: on ? m.color : 'var(--color-neutral-dot)', color: ws?.ink ?? '#fff' }}>
          {ws ? <WorkspaceGlyph icon={ws.icon} size={24} /> : null}
        </span>
        <div className="mt-3 flex items-center gap-2">
          <h2 className="text-xl font-semibold">{m.name}</h2>
          <span className={clsx('rounded-full px-2 py-0.5 text-[11px] font-semibold', on ? 'bg-success-soft text-success' : 'bg-surface-2 text-muted')}>{on ? 'Aktif' : 'Mati'}</span>
        </div>
        <p className="text-[13px] text-muted">{m.description}</p>
        <div className="mt-3 flex gap-3.5 text-xs">
          <span>
            <b className="text-base">{menus.length}</b> <span className="text-muted">menu</span>
          </span>
          <span>
            <b className="text-base">{m.workspaces.length}</b> <span className="text-muted">ruang kerja</span>
          </span>
          <span>
            <b className="text-base">{m.prefixes.length}</b> <span className="text-muted">kelompok izin</span>
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-4 px-5 py-4 text-[13px]">
        <div>
          <p className="mb-2 font-semibold">Hubungan dengan modul lain</p>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="w-[108px] shrink-0 text-muted">Butuh</span>
            {m.requires.length ? m.requires.map(chip) : <span className="text-muted">tidak ada — bisa berdiri sendiri</span>}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <span className="w-[108px] shrink-0 text-muted">Dibutuhkan oleh</span>
            {usedBy.length ? usedBy.map(chip) : <span className="text-muted">tidak ada</span>}
          </div>
        </div>
        <div>
          <p className="mb-2 font-semibold">{on ? 'Kalau dimatikan' : 'Kalau dinyalakan lagi'}</p>
          <ul className="flex flex-col gap-1.5">
            {items.map((x, i) => (
              <li key={i} className="flex items-start gap-2.5 text-[12.5px] leading-[18px]">
                <span aria-hidden className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full text-xs font-bold" style={{ background: `${SYM[x.k][1]}1A`, color: SYM[x.k][1] }}>
                  {SYM[x.k][0]}
                </span>
                <span className="min-w-0 flex-1">{x.t}</span>
              </li>
            ))}
          </ul>
        </div>
        {on && blockers.length ? (
          <div role="alert" className="flex flex-col gap-2 rounded-xl bg-warning-soft px-3 py-2.5 text-[12.5px] leading-[18px] text-warning">
            Tidak bisa dimatikan selama {names(blockers)} masih menyala.
            <Button variant="ghost" disabled={readOnly} onClick={() => onApply([], [...blockers, m.id])}>
              Matikan {names([...blockers, m.id])} sekaligus
            </Button>
          </div>
        ) : null}
        {!on && missing.length ? (
          <div role="alert" className="flex flex-col gap-2 rounded-xl bg-warning-soft px-3 py-2.5 text-[12.5px] leading-[18px] text-warning">
            Nyalakan {names(missing)} dulu, baru modul ini bisa dinyalakan.
            <Button variant="ghost" disabled={readOnly} onClick={() => onApply([...missing, m.id], [])}>
              Nyalakan {names([...missing, m.id])} sekaligus
            </Button>
          </div>
        ) : null}
        <div>
          <p className="mb-2 font-semibold">Riwayat</p>
          <div className="flex flex-col gap-1.5 border-l-2 border-surface-2 pl-2.5 text-xs">
            {log.map((l, i) => (
              <span key={i}>
                {l.enabled ? 'Dinyalakan' : 'Dimatikan'} oleh {l.by ?? 'sistem'} <span className="text-muted">· {when(l.at)}</span>
              </span>
            ))}
            <span>
              {m.isNew ? 'Modul baru tersedia di v0.11' : 'Aktif sejak perusahaan dibuat'} <span className="text-muted">· {m.isNew ? '17 Nov 2026' : 'awal'}</span>
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
}
