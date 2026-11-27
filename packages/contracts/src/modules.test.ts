import { describe, expect, it } from 'vitest';
import { activeDependents, applyModuleChange, effectivePermissions, setModulesSchema, missingRequirements, MODULES, moduleOfPermission, type ModuleId } from './modules';
import { P } from './permissions';
import { workspacesFor } from './workspaces';

const ALL = Object.values(P).flatMap((g) => Object.values(g)) as string[];
const allOn = () => true;
const without = (...off: ModuleId[]) => (m: ModuleId) => !off.includes(m);

describe('company modules (ADR-037)', () => {
  it('every permission has at most one owning module; core.* stays platform', () => {
    for (const k of ALL) {
      const owners = MODULES.filter((m) => m.prefixes.some((p) => k.startsWith(p)));
      expect(owners.length, k).toBeLessThanOrEqual(1);
      if (k.startsWith('core.')) expect(owners, k).toHaveLength(0);
      else expect(owners, k).toHaveLength(1);
    }
  });

  it('every module owns at least one permission and every requirement exists', () => {
    for (const m of MODULES) {
      expect(ALL.some((k) => moduleOfPermission(k) === m.id), m.id).toBe(true);
      for (const r of m.requires) expect(MODULES.some((x) => x.id === r)).toBe(true);
    }
  });

  it('switching a module off removes its permissions and its workspace, nothing else', () => {
    expect(effectivePermissions(ALL, allOn)).toEqual(ALL);
    const eff = effectivePermissions(ALL, without('hrd'));
    expect(eff.some((k) => k.startsWith('hr.'))).toBe(false);
    expect(eff).toContain(P.attendance.self);
    expect(eff).toContain(P.system.view);
    const ws = workspacesFor(eff).map((w) => w.id);
    expect(ws).not.toContain('hrd');
    expect(ws).toContain('absensi');
    expect(ws).toContain('admin');
  });

  it('Kasir and Toko split the pos.* keys', () => {
    expect(moduleOfPermission(P.posSale.create)).toBe('kasir');
    expect(moduleOfPermission(P.posReport.view)).toBe('toko');
  });

  it('dependencies: Absensi needs HRD; Penggajian needs HRD and Keuangan', () => {
    expect(missingRequirements('penggajian', without('keuangan'))).toEqual(['keuangan']);
    expect(activeDependents('hrd', allOn)).toEqual(['absensi', 'penggajian']);
    expect(activeDependents('hrd', without('absensi', 'penggajian'))).toEqual([]);
    expect(missingRequirements('absensi', without('hrd'))).toEqual(['hrd']);
  });
});

describe('module switch on the server (B1)', () => {
  it('turning off a needed module is refused with both names; together is fine', () => {
    expect(applyModuleChange([], [], ['hrd'])).toEqual({ error: 'HRD tidak bisa dimatikan selama Absensi menyala. Matikan Absensi dulu, atau matikan keduanya sekaligus.' });
    expect(applyModuleChange([], [], ['hrd', 'absensi'])).toHaveProperty('error');
    expect(applyModuleChange([], [], ['hrd', 'absensi', 'penggajian'])).toEqual({ off: ['hrd', 'absensi', 'penggajian'] });
    expect(applyModuleChange(['hrd', 'absensi'], ['absensi'], [])).toEqual({ error: 'Absensi butuh HRD. Nyalakan HRD juga.' });
    expect(applyModuleChange(['hrd', 'absensi'], ['absensi', 'hrd'], [])).toEqual({ off: [] });
    expect(applyModuleChange([], [], ['gudang'])).toHaveProperty('error');
    expect(applyModuleChange([], [], ['kantor'])).toEqual({ off: ['kantor'] });
  });

  it('request schema', () => {
    expect(setModulesSchema.safeParse({ off: ['kantor'] }).success).toBe(true);
    expect(setModulesSchema.safeParse({ on: ['hrd'], off: ['hrd'] }).success).toBe(false);
    expect(setModulesSchema.safeParse({}).success).toBe(false);
    expect(setModulesSchema.safeParse({ off: ['bukan-modul'] }).success).toBe(false);
  });
});
