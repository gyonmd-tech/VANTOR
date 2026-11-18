import { Injectable, OnModuleInit } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import { P, PTKP_CODES, type ImportColumnDto } from '@vantor/contracts';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import type { Actor } from '../../platform/auth/actor.js';
import { CellErrors, parseBool, parseDate } from '../../platform/datahub/cells.js';
import { DataHubRegistry, markDuplicates, type DataImporter, type PlannedRow, type RawRow } from '../../platform/datahub/importer.js';
import { HrSensitiveService } from './sensitive.js';

type Parsed = {
  code: string;
  name: string;
  gender: 'L' | 'P';
  birthDate: string;
  phone: string;
  email: string | null;
  nik: string;
  branchId: string;
  departmentId: string;
  positionId: string;
  supervisorCode: string | null;
  employmentType: 'PKWTT' | 'PKWT' | 'HARIAN' | 'MAGANG';
  joinDate: string;
  contractEnd: string | null;
  address: string;
  npwp: string;
  ptkp: string;
  bankName: string;
  bankAccount: string;
  active: boolean;
};

const TYPES = ['PKWTT', 'PKWT', 'HARIAN', 'MAGANG'] as const;

/**
 * Data Hub › Karyawan (H2): import & export employees by code. Sensitive columns are written
 * sealed and never exported (an export of sensitive data is its own logged action, ADR-040).
 */
@Injectable()
export class HrEmployeesImporter implements DataImporter, OnModuleInit {
  readonly entity = 'employees' as const;
  readonly label = 'Karyawan (HRD)';
  readonly columns: ImportColumnDto[] = [
    { key: 'kode', header: 'kode', required: true, example: 'EMP-0001' },
    { key: 'nama', header: 'nama', required: true, example: 'Dewi Santika' },
    { key: 'jenis_kelamin', header: 'jenis_kelamin', required: true, example: 'P', note: 'L/P' },
    { key: 'tanggal_lahir', header: 'tanggal_lahir', required: true, example: '1998-04-12' },
    { key: 'hp', header: 'hp', required: true, example: '081234567890' },
    { key: 'email', header: 'email', required: false, example: '' },
    { key: 'nik', header: 'nik', required: true, example: '3275011204980002', note: '16 angka; disimpan tersegel' },
    { key: 'cabang', header: 'cabang', required: true, example: 'TK-BKS', note: 'kode cabang' },
    { key: 'departemen', header: 'departemen', required: true, example: 'TOKO', note: 'kode departemen' },
    { key: 'jabatan', header: 'jabatan', required: true, example: 'Kasir', note: 'nama jabatan di departemen itu' },
    { key: 'atasan', header: 'atasan', required: false, example: 'EMP-0007', note: 'kode karyawan atasan' },
    { key: 'status', header: 'status', required: true, example: 'PKWT', note: 'PKWTT, PKWT, HARIAN, MAGANG' },
    { key: 'tanggal_masuk', header: 'tanggal_masuk', required: true, example: '2025-06-03' },
    { key: 'akhir_kontrak', header: 'akhir_kontrak', required: false, example: '2026-11-30', note: 'wajib untuk PKWT' },
    { key: 'alamat', header: 'alamat', required: false, example: 'Jl. Melati 7, Bekasi', note: 'disimpan tersegel' },
    { key: 'npwp', header: 'npwp', required: false, example: '' },
    { key: 'ptkp', header: 'ptkp', required: false, example: 'TK/0', note: PTKP_CODES.join(', ') },
    { key: 'bank', header: 'bank', required: false, example: 'BCA' },
    { key: 'rekening', header: 'rekening', required: false, example: '', note: 'disimpan tersegel' },
    { key: 'aktif', header: 'aktif', required: false, example: 'ya', note: 'kosong = ya' },
  ];

  constructor(
    private readonly registry: DataHubRegistry,
    private readonly prisma: PrismaService,
    private readonly sensitive: HrSensitiveService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  private guard(actor: Actor): void {
    if (!actor.permissions.has(P.hr.manage)) throw new DomainError('HR_IMPORT_FORBIDDEN', 'Impor karyawan butuh izin mengelola data karyawan (HRD).');
  }

  private async parse(tx: Tx, actor: Actor, rows: RawRow[]) {
    const [branches, deps, poss] = await Promise.all([
      tx.branch.findMany({ where: { companyId: actor.companyId }, select: { id: true, code: true } }),
      tx.hrDepartment.findMany({ where: { companyId: actor.companyId }, select: { id: true, code: true } }),
      tx.hrPosition.findMany({ where: { companyId: actor.companyId }, select: { id: true, name: true, departmentId: true } }),
    ]);
    return rows.map((r) => {
      const v = r.values;
      const e = new CellErrors();
      const req = (k: string, label: string) => {
        const x = (v[k] ?? '').trim();
        if (!x) e.errors.push(`${label} wajib diisi`);
        return x;
      };
      const code = req('kode', 'kode').toUpperCase();
      const name = req('nama', 'nama');
      const gender = (v.jenis_kelamin ?? '').trim().toUpperCase();
      if (gender !== 'L' && gender !== 'P') e.errors.push('jenis_kelamin harus L atau P');
      const birth = parseDate(v.tanggal_lahir, 'tanggal_lahir');
      const join = parseDate(v.tanggal_masuk, 'tanggal_masuk');
      const phone = req('hp', 'hp');
      if (phone && !/^[0-9+\-\s]{8,20}$/.test(phone)) e.errors.push('hp tidak valid');
      const nik = (v.nik ?? '').replace(/\D/g, '');
      if (!/^\d{16}$/.test(nik)) e.errors.push('nik harus 16 angka');
      const branch = branches.find((b) => b.code.toUpperCase() === (v.cabang ?? '').trim().toUpperCase());
      if (!branch) e.errors.push(`cabang "${v.cabang ?? ''}" tidak ditemukan`);
      const dep = deps.find((d) => d.code.toUpperCase() === (v.departemen ?? '').trim().toUpperCase());
      if (!dep) e.errors.push(`departemen "${v.departemen ?? ''}" tidak ditemukan`);
      const pos = dep ? poss.find((p) => p.departmentId === dep.id && p.name.toLowerCase() === (v.jabatan ?? '').trim().toLowerCase()) : undefined;
      if (dep && !pos) e.errors.push(`jabatan "${v.jabatan ?? ''}" tidak ada di departemen ${dep.code}`);
      const type = (v.status ?? '').trim().toUpperCase();
      if (!TYPES.includes(type as (typeof TYPES)[number])) e.errors.push('status harus PKWTT, PKWT, HARIAN, atau MAGANG');
      const end = v.akhir_kontrak?.trim() ? parseDate(v.akhir_kontrak, 'akhir_kontrak') : null;
      if (type === 'PKWT' && !end) e.errors.push('akhir_kontrak wajib untuk PKWT');
      const ptkp = (v.ptkp ?? '').trim().toUpperCase() || 'TK/0';
      if (!(PTKP_CODES as readonly string[]).includes(ptkp)) e.errors.push(`ptkp harus salah satu: ${PTKP_CODES.join(', ')}`);
      const account = (v.rekening ?? '').replace(/\D/g, '');
      if (account && account.length < 6) e.errors.push('rekening minimal 6 angka');
      const active = parseBool(v.aktif, 'aktif', true);
      const errors = [...e.errors, ...[birth, join, end, active].flatMap((c) => (c && !c.ok ? [c.error] : []))];
      const parsed: Parsed | null = errors.length
        ? null
        : {
            code,
            name,
            gender: gender as 'L' | 'P',
            birthDate: (birth as { value: string }).value,
            phone,
            email: (v.email ?? '').trim() || null,
            nik,
            branchId: branch!.id,
            departmentId: dep!.id,
            positionId: pos!.id,
            supervisorCode: (v.atasan ?? '').trim().toUpperCase() || null,
            employmentType: type as Parsed['employmentType'],
            joinDate: (join as { value: string }).value,
            contractEnd: end && end.ok ? end.value : null,
            address: (v.alamat ?? '').trim(),
            npwp: (v.npwp ?? '').trim(),
            ptkp,
            bankName: (v.bank ?? '').trim(),
            bankAccount: account,
            active: (active as { value: boolean }).value,
          };
      return { rowNo: r.rowNo, key: code, errors, parsed };
    });
  }

  async plan(tx: Tx, actor: Actor, rows: RawRow[]): Promise<PlannedRow[]> {
    this.guard(actor);
    const parsed = await this.parse(tx, actor, rows);
    const codes = parsed.map((p) => p.key).filter(Boolean);
    const existing = await tx.hrEmployee.findMany({ where: { companyId: actor.companyId, code: { in: codes } } });
    const known = new Set([...existing.map((e) => e.code), ...codes]);
    const plan: PlannedRow[] = parsed.map((p) => {
      if (!p.parsed) return { rowNo: p.rowNo, key: p.key, action: 'ERROR', errors: p.errors };
      if (p.parsed.supervisorCode && !known.has(p.parsed.supervisorCode)) return { rowNo: p.rowNo, key: p.key, action: 'ERROR', errors: [`atasan "${p.parsed.supervisorCode}" tidak ditemukan`] };
      const e = existing.find((x) => x.code === p.key);
      if (!e) return { rowNo: p.rowNo, key: p.key, action: 'CREATE', errors: [] };
      const now = { nama: e.name, hp: e.phone, cabang: e.branchId, departemen: e.departmentId, jabatan: e.positionId, status: e.employmentType, aktif: e.active };
      const next = { nama: p.parsed.name, hp: p.parsed.phone, cabang: p.parsed.branchId, departemen: p.parsed.departmentId, jabatan: p.parsed.positionId, status: p.parsed.employmentType, aktif: p.parsed.active };
      const changes = Object.fromEntries(Object.entries(next).filter(([k, val]) => (now as Record<string, unknown>)[k] !== val).map(([k, val]) => [k, { from: (now as Record<string, unknown>)[k], to: val }]));
      return { rowNo: p.rowNo, key: p.key, action: Object.keys(changes).length ? 'UPDATE' : 'UNCHANGED', errors: [], changes };
    });
    return markDuplicates(plan);
  }

  async apply(tx: Tx, actor: Actor, rows: RawRow[], plan: PlannedRow[]): Promise<{ notes?: string[] }> {
    this.guard(actor);
    const parsed = await this.parse(tx, actor, rows);
    const ids = new Map<string, string>((await tx.hrEmployee.findMany({ where: { companyId: actor.companyId }, select: { id: true, code: true } })).map((e) => [e.code, e.id]));
    const todo = parsed.filter((p) => p.parsed && plan.find((x) => x.rowNo === p.rowNo && (x.action === 'CREATE' || x.action === 'UPDATE')));
    // Create first (without supervisor), then link supervisors: a file may list a lead after their team.
    for (const p of todo) {
      const x = p.parsed!;
      const data = { name: x.name, gender: x.gender, birthDate: new Date(x.birthDate), phone: x.phone, email: x.email, branchId: x.branchId, departmentId: x.departmentId, positionId: x.positionId, employmentType: x.employmentType, joinDate: new Date(x.joinDate), contractEnd: x.contractEnd ? new Date(x.contractEnd) : null, active: x.active, updatedAt: new Date() };
      let id = ids.get(x.code);
      if (id) await tx.hrEmployee.update({ where: { id }, data });
      else {
        id = uuidv7();
        await tx.hrEmployee.create({ data: { id, companyId: actor.companyId, code: x.code, ...data, contractNo: x.employmentType === 'PKWT' ? 1 : null, contractStart: x.employmentType === 'PKWT' ? new Date(x.joinDate) : null, methods: ['HP'] } });
        ids.set(x.code, id);
      }
      await this.sensitive.write(tx, actor.companyId, id, { nik: x.nik, npwp: x.npwp || null, bankName: x.bankName, bankAccount: x.bankAccount, address: x.address, ptkp: x.ptkp });
    }
    for (const p of todo) {
      const x = p.parsed!;
      await tx.hrEmployee.update({ where: { id: ids.get(x.code)! }, data: { supervisorId: x.supervisorCode ? (ids.get(x.supervisorCode) ?? null) : null } });
    }
    return { notes: ['Data sensitif (NIK, alamat, rekening) disimpan tersegel dan tidak ikut diekspor.'] };
  }

  async exportRows(actor: Actor): Promise<Record<string, string>[]> {
    this.guard(actor);
    const [emps, branches, deps, poss] = await Promise.all([
      this.prisma.hrEmployee.findMany({ where: { companyId: actor.companyId }, orderBy: { code: 'asc' } }),
      this.prisma.branch.findMany({ where: { companyId: actor.companyId }, select: { id: true, code: true } }),
      this.prisma.hrDepartment.findMany({ where: { companyId: actor.companyId }, select: { id: true, code: true } }),
      this.prisma.hrPosition.findMany({ where: { companyId: actor.companyId }, select: { id: true, name: true } }),
    ]);
    const d = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : '');
    return emps.map((e) => ({
      kode: e.code,
      nama: e.name,
      jenis_kelamin: e.gender,
      tanggal_lahir: d(e.birthDate),
      hp: e.phone,
      email: e.email ?? '',
      nik: '',
      cabang: branches.find((b) => b.id === e.branchId)?.code ?? '',
      departemen: deps.find((x) => x.id === e.departmentId)?.code ?? '',
      jabatan: poss.find((x) => x.id === e.positionId)?.name ?? '',
      atasan: emps.find((x) => x.id === e.supervisorId)?.code ?? '',
      status: e.employmentType,
      tanggal_masuk: d(e.joinDate),
      akhir_kontrak: d(e.contractEnd),
      alamat: '',
      npwp: '',
      ptkp: '',
      bank: '',
      rekening: '',
      aktif: e.active ? 'ya' : 'tidak',
    }));
  }
}
