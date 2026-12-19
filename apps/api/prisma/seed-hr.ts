/**
 * M10 B3: demo HRD data for the seeded company — departments, positions and ~60 employees with
 * sealed (fake) sensitive data; B4 adds shifts, holidays and a published schedule. Each part is
 * idempotent: skipped when that data already exists.
 * Run: pnpm --filter @vantor/api db:seed:hr
 */
import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { uuidv7 } from '@vantor/domain-kit';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { AppConfig } from '../src/config.js';
import { HrCrypto } from '../src/modules/hr/sensitive.js';

try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../../../.env'));
} catch {
  /* env from shell */
}
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
/** Prisma's `schema` parameter removed; sslmode and the rest kept (hosted databases). */
const pgUrl = (raw: string) => {
  const u = new URL(raw);
  u.searchParams.delete('schema');
  return u.toString();
};
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: pgUrl(url), options: '-c timezone=UTC' }) });

let s = 20261118;
const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)]!;
const digits = (n: number) => Array.from({ length: n }, () => Math.floor(rnd() * 10)).join('');

const DEPS = [
  { code: 'DIREKSI', name: 'Direksi', color: '#6447B5', positions: [['Direktur', 'Direksi', 1]] },
  { code: 'HRD', name: 'HRD', color: '#A16207', positions: [['Manajer HRD', 'Manajer', 1], ['Staf HRD', 'Staf', 2]] },
  { code: 'KEU', name: 'Keuangan', color: '#1F9E74', positions: [['Manajer Keuangan', 'Manajer', 1], ['Staf Keuangan', 'Staf', 3]] },
  { code: 'PUR', name: 'Purchasing', color: '#2F6FDB', positions: [['Staf Purchasing', 'Staf', 2]] },
  { code: 'SALES', name: 'Penjualan', color: '#C99A06', positions: [['Salesman', 'Staf', 4], ['Admin Penjualan', 'Staf', 2]] },
  { code: 'DIST', name: 'Distribusi', color: '#B42318', positions: [['Sopir', 'Staf', 4], ['Kenek', 'Staf', 3]] },
  { code: 'GUDANG', name: 'Gudang', color: '#FB923C', positions: [['Kepala Gudang', 'Supervisor', 1], ['Staf Gudang', 'Staf', 6]] },
  { code: 'TOKO', name: 'Toko', color: '#7DB213', positions: [['Kepala Toko', 'Supervisor', 3], ['Kasir', 'Staf', 9], ['Pramuniaga', 'Staf', 9], ['Satpam', 'Staf', 3]] },
  { code: 'IT', name: 'IT', color: '#334155', positions: [['Admin Sistem', 'Staf', 1]] },
] as const;

/** Named people from the HRD design (the rest is generated). */
const NAMED: [string, 'L' | 'P', string, string, string, string | null][] = [
  // name, gender, dept code, position, branch code, supervisor name
  ['Hartono Wijaya', 'L', 'DIREKSI', 'Direktur', 'DC-CKR', null],
  ['Rini Kartika', 'P', 'HRD', 'Manajer HRD', 'DC-CKR', 'Hartono Wijaya'],
  ['Maya Lestari', 'P', 'HRD', 'Staf HRD', 'DC-CKR', 'Rini Kartika'],
  ['Fitri Handayani', 'P', 'TOKO', 'Kepala Toko', 'TK-BKS', 'Hartono Wijaya'],
  ['Dewi Santika', 'P', 'TOKO', 'Kasir', 'TK-BKS', 'Fitri Handayani'],
  ['Yoga Pratama', 'L', 'TOKO', 'Kasir', 'TK-BKS', 'Fitri Handayani'],
  ['Rina Anggraini', 'P', 'TOKO', 'Kasir', 'TK-BKS', 'Fitri Handayani'],
  ['Doni Saputra', 'L', 'TOKO', 'Pramuniaga', 'TK-BKS', 'Fitri Handayani'],
  ['Sari Wulandari', 'P', 'TOKO', 'Pramuniaga', 'TK-BKS', 'Fitri Handayani'],
  ['Nur Aini', 'P', 'TOKO', 'Pramuniaga', 'TK-BKS', 'Fitri Handayani'],
  ['Hendra Wijaya', 'L', 'TOKO', 'Satpam', 'TK-BKS', 'Fitri Handayani'],
  ['Bayu Kurniawan', 'L', 'GUDANG', 'Staf Gudang', 'TK-BKS', 'Fitri Handayani'],
  ['Lukman Hakim', 'L', 'TOKO', 'Pramuniaga', 'TK-BKS', 'Fitri Handayani'],
  ['Agus Salim', 'L', 'GUDANG', 'Kepala Gudang', 'DC-CKR', 'Hartono Wijaya'],
  ['Budi Santoso', 'L', 'DIST', 'Sopir', 'DC-CKR', 'Agus Salim'],
];
const FIRST_L = ['Adi', 'Rizky', 'Fajar', 'Eko', 'Dimas', 'Arif', 'Wahyu', 'Teguh', 'Ilham', 'Rudi', 'Joko', 'Andi'];
const FIRST_P = ['Putri', 'Ayu', 'Siti', 'Indah', 'Nadia', 'Wulan', 'Ratna', 'Lina', 'Tari', 'Mega', 'Yuni', 'Dian'];
const LAST = ['Pratama', 'Saputra', 'Lestari', 'Hidayat', 'Kusuma', 'Purnama', 'Wibowo', 'Nugroho', 'Rahmawati', 'Setiawan', 'Permata', 'Gunawan'];
const STREETS = ['Jl. Melati', 'Jl. Kenanga', 'Jl. Mawar', 'Jl. Anggrek', 'Jl. Flamboyan', 'Jl. Cempaka'];
const CITIES: Record<string, string> = { 'DC-CKR': 'Cikarang', 'TK-BKS': 'Bekasi', 'TK-CBT': 'Cibitung', 'TK-TMB': 'Tambun' };

async function main() {
  const company = await prisma.company.findFirst({ orderBy: { createdAt: 'asc' } });
  if (!company) throw new Error('Run the main seed first (pnpm db:seed)');
  if (await prisma.hrDepartment.count({ where: { companyId: company.id } })) {
    console.log('HR demo employees already present.');
    await seedSchedule(company.id);
    await seedAttendance(company.id);
    await seedLeave(company.id);
    await seedPayroll(company.id);
    return;
  }
  const crypto = new HrCrypto(new AppConfig());
  const branches = await prisma.branch.findMany({ where: { companyId: company.id } });
  const branch = (code: string) => branches.find((b) => b.code === code) ?? branches[0]!;
  const deps = new Map<string, string>();
  const poss = new Map<string, { id: string; dep: string }>();
  for (const d of DEPS) {
    const id = uuidv7();
    deps.set(d.code, id);
    await prisma.hrDepartment.create({ data: { id, companyId: company.id, code: d.code, name: d.name, color: d.color } });
    for (const [name, level, seats] of d.positions) {
      const pid = uuidv7();
      poss.set(name, { id: pid, dep: d.code });
      await prisma.hrPosition.create({ data: { id: pid, companyId: company.id, departmentId: id, name, level, seats } });
    }
  }
  type P = { name: string; gender: 'L' | 'P'; dep: string; pos: string; branch: string; lead: string | null };
  const people: P[] = NAMED.map(([name, gender, dep, pos, br, lead]) => ({ name, gender, dep, pos, branch: br, lead }));
  // Two more stores with their own head, and staff across the company.
  for (const br of ['TK-CBT', 'TK-TMB']) {
    const head = `${pick(FIRST_P)} ${pick(LAST)}`;
    people.push({ name: head, gender: 'P', dep: 'TOKO', pos: 'Kepala Toko', branch: br, lead: 'Hartono Wijaya' });
    for (const pos of ['Kasir', 'Kasir', 'Pramuniaga', 'Pramuniaga', 'Satpam']) {
      const g = rnd() < 0.5 ? 'L' : 'P';
      people.push({ name: `${pick(g === 'L' ? FIRST_L : FIRST_P)} ${pick(LAST)}`, gender: g, dep: 'TOKO', pos, branch: br, lead: head });
    }
  }
  for (const [dep, pos, n, lead] of [['GUDANG', 'Staf Gudang', 4, 'Agus Salim'], ['DIST', 'Sopir', 3, 'Agus Salim'], ['DIST', 'Kenek', 3, 'Agus Salim'], ['SALES', 'Salesman', 4, 'Hartono Wijaya'], ['SALES', 'Admin Penjualan', 2, 'Hartono Wijaya'], ['KEU', 'Staf Keuangan', 2, 'Hartono Wijaya'], ['PUR', 'Staf Purchasing', 2, 'Hartono Wijaya'], ['IT', 'Admin Sistem', 1, 'Hartono Wijaya'], ['HRD', 'Staf HRD', 1, 'Rini Kartika']] as const) {
    for (let i = 0; i < n; i++) {
      const g = rnd() < 0.55 ? 'L' : 'P';
      people.push({ name: `${pick(g === 'L' ? FIRST_L : FIRST_P)} ${pick(LAST)}`, gender: g, dep, pos, branch: 'DC-CKR', lead });
    }
  }
  const ids = new Map<string, string>();
  let n = 0;
  for (const p of people) {
    n += 1;
    const id = uuidv7();
    ids.set(p.name, id);
    const pkwt = p.name === 'Dewi Santika' || p.name === 'Budi Santoso' || (p.pos !== 'Kepala Toko' && !p.pos.startsWith('Manajer') && p.pos !== 'Direktur' && rnd() < 0.35);
    const join = p.name === 'Dewi Santika' ? '2025-06-03' : `${2019 + Math.floor(rnd() * 7)}-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 27)).padStart(2, '0')}`;
    const end = p.name === 'Dewi Santika' ? '2026-11-30' : pkwt ? `2027-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-28` : null;
    const br = branch(p.branch);
    await prisma.hrEmployee.create({
      data: {
        id,
        companyId: company.id,
        code: `EMP-${String(n).padStart(4, '0')}`,
        name: p.name,
        gender: p.gender,
        birthDate: new Date(`${1975 + Math.floor(rnd() * 28)}-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 27)).padStart(2, '0')}`),
        phone: `08${digits(10)}`,
        email: null,
        branchId: br.id,
        departmentId: deps.get(p.dep)!,
        positionId: poss.get(p.pos)!.id,
        employmentType: pkwt ? 'PKWT' : 'PKWTT',
        joinDate: new Date(join),
        contractNo: pkwt ? 1 : null,
        contractStart: pkwt ? new Date(join) : null,
        contractEnd: end ? new Date(end) : null,
        methods: p.branch === 'DC-CKR' && p.dep === 'GUDANG' ? ['MESIN'] : ['HP'],
        workPatternId: p.branch.startsWith('TK') ? 'toko' : 'kantor',
      },
    });
    const nik = `32${p.branch === 'DC-CKR' ? '16' : '75'}${digits(12)}`;
    await prisma.hrEmployeeSensitive.create({
      data: {
        employeeId: id,
        companyId: company.id,
        nikEnc: crypto.seal(nik),
        nikHash: crypto.nikHash(nik),
        npwpEnc: rnd() < 0.6 ? crypto.seal(`${digits(2)}.${digits(3)}.${digits(3)}.${digits(1)}-${digits(3)}.000`) : null,
        bankName: pick(['BCA', 'BRI', 'Mandiri', 'BNI']),
        bankAccountEnc: crypto.seal(digits(10)),
        addressEnc: crypto.seal(`${pick(STREETS)} No. ${1 + Math.floor(rnd() * 90)}, RT 0${1 + Math.floor(rnd() * 9)}/RW 0${1 + Math.floor(rnd() * 9)}, ${CITIES[p.branch] ?? 'Bekasi'}`),
        ptkp: pick(['TK/0', 'TK/0', 'K/0', 'K/1', 'K/2']),
      },
    });
  }
  for (const p of people) if (p.lead && ids.has(p.lead)) await prisma.hrEmployee.update({ where: { id: ids.get(p.name)! }, data: { supervisorId: ids.get(p.lead)! } });
  await prisma.hrDepartment.update({ where: { id: deps.get('HRD')! }, data: { headEmployeeId: ids.get('Rini Kartika')! } });
  await prisma.hrDepartment.update({ where: { id: deps.get('TOKO')! }, data: { headEmployeeId: ids.get('Fitri Handayani')! } });
  await prisma.hrDepartment.update({ where: { id: deps.get('DIREKSI')! }, data: { headEmployeeId: ids.get('Hartono Wijaya')! } });
  await prisma.hrDepartment.update({ where: { id: deps.get('GUDANG')! }, data: { headEmployeeId: ids.get('Agus Salim')! } });
  console.log(`HR demo data: ${DEPS.length} departments, ${poss.size} positions, ${people.length} employees.`);
  await seedSchedule(company.id);
  await seedAttendance(company.id);
  await seedLeave(company.id);
  await seedPayroll(company.id);
}

// ── B4: shifts, holiday calendar, published schedule (60 days back, 45 ahead) ───────────────
const SHIFTS = [
  ['P', 'Pagi', '07:00', '15:00', '11:30', 60, '#7DB213', false],
  ['S', 'Siang', '14:00', '22:00', '18:00', 60, '#2F6FE4', false],
  ['M', 'Middle', '10:00', '18:00', '13:00', 60, '#A16207', false],
  ['K', 'Kantor', '08:00', '17:00', '12:00', 60, '#6447B5', false],
  ['G', 'Gudang', '08:00', '17:00', '12:00', 60, '#1F7A4D', false],
  ['N', 'Malam', '22:00', '06:00', '02:00', 60, '#0F141B', false],
  ['O', 'Opname', '17:00', '21:00', null, 0, '#4338CA', true],
] as const;
const HOLIDAYS: [string, string, string?][] = [
  ['01-01', 'Tahun Baru'],
  ['05-01', 'Hari Buruh'],
  ['06-01', 'Hari Lahir Pancasila'],
  ['08-17', 'Hari Kemerdekaan'],
  ['12-24', 'Cuti bersama Natal', 'CUTI_BERSAMA'],
  ['12-25', 'Natal'],
];
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const plus = (s: string, n: number) => ymd(new Date(Date.parse(`${s}T00:00:00Z`) + n * 86_400_000));

async function seedSchedule(companyId: string) {
  if (await prisma.hrShift.count({ where: { companyId } })) {
    console.log('HR schedule already present — nothing to do.');
    return;
  }
  const code = new Map<string, string>();
  for (const [c, name, start, end, breakStart, breakMinutes, color, overtime] of SHIFTS) {
    const id = uuidv7();
    code.set(c, id);
    await prisma.hrShift.create({ data: { id, companyId, code: c, name, start, end, breakStart, breakMinutes, color, overtime } });
  }
  const today = ymd(new Date(Date.now() + 7 * 3_600_000));
  const year = Number(today.slice(0, 4));
  const holidays = new Set<string>();
  for (const y of [year - 1, year, year + 1])
    for (const [md, name, kind] of HOLIDAYS) {
      holidays.add(`${y}-${md}`);
      await prisma.hrHoliday.create({ data: { companyId, date: new Date(`${y}-${md}`), name, kind: kind ?? 'NASIONAL' } });
    }
  const people = await prisma.hrEmployee.findMany({ where: { companyId, active: true }, orderBy: { code: 'asc' }, });
  const positions = new Map((await prisma.hrPosition.findMany({ where: { companyId } })).map((p) => [p.id, p.name]));
  const rows: { employeeId: string; date: Date; companyId: string; shiftId: string | null }[] = [];
  people.forEach((e, idx) => {
    const pos = positions.get(e.positionId) ?? '';
    for (let d = plus(today, -60); d <= plus(today, 45); d = plus(d, 1)) {
      const w = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7; // 0 = Monday
      const n = Math.round((Date.parse(d) - Date.parse('2026-01-05')) / 86_400_000);
      let c: string | null;
      if (holidays.has(d)) c = null;
      else if (pos === 'Satpam') c = (n + idx) % 7 === 3 ? null : Math.floor((n + idx) / 7) % 2 === 0 ? 'P' : 'N';
      else if (e.workPatternId === 'toko' && pos !== 'Kepala Toko') {
        const off = (n + idx * 3) % 7;
        c = off >= 5 ? null : Math.floor((n + idx) / 7) % 2 === 0 ? (idx % 2 ? 'S' : 'P') : idx % 2 ? 'P' : 'S';
      } else if (pos.includes('Gudang') || pos === 'Sopir' || pos === 'Kenek') c = w <= 5 ? 'G' : null;
      else c = w <= 4 ? 'K' : null;
      rows.push({ employeeId: e.id, date: new Date(d), companyId, shiftId: c ? code.get(c)! : null });
    }
  });
  for (let i = 0; i < rows.length; i += 1000) await prisma.hrScheduleEntry.createMany({ data: rows.slice(i, i + 1000) });
  await prisma.hrSchedulePublication.create({ data: { id: uuidv7(), companyId, publishedBy: (await prisma.user.findFirstOrThrow({ where: { username: 'admin' } })).id, changes: rows.length } });
  console.log(`HR schedule: ${SHIFTS.length} shifts, ${holidays.size} holidays, ${rows.length} schedule days.`);
}

// ── M11: payroll grades & a salary profile for every demo employee (TD-74) ─────────────────────
const GRADES = [
  { code: 'I', name: 'Staf pemula', frequency: 'MONTHLY', taxMethod: 'GROSS', components: [['POKOK', 'Gaji pokok', 'FIXED', 3_700_000], ['MAKAN', 'Uang makan', 'PER_DAY', 25_000], ['TRANSPORT', 'Tunjangan transport', 'FIXED', 300_000]] },
  { code: 'II', name: 'Staf', frequency: 'MONTHLY', taxMethod: 'GROSS', components: [['POKOK', 'Gaji pokok', 'FIXED', 4_500_000], ['MAKAN', 'Uang makan', 'PER_DAY', 25_000], ['TRANSPORT', 'Tunjangan transport', 'FIXED', 400_000]] },
  { code: 'III', name: 'Supervisor', frequency: 'MONTHLY', taxMethod: 'GROSS', components: [['POKOK', 'Gaji pokok', 'FIXED', 6_500_000], ['JABATAN', 'Tunjangan jabatan', 'FIXED', 1_000_000], ['MAKAN', 'Uang makan', 'PER_DAY', 30_000]] },
  { code: 'IV', name: 'Manajer & direksi', frequency: 'MONTHLY', taxMethod: 'GROSS_UP', components: [['POKOK', 'Gaji pokok', 'FIXED', 12_000_000], ['JABATAN', 'Tunjangan jabatan', 'FIXED', 3_000_000]] },
  { code: 'H', name: 'Pekerja harian', frequency: 'WEEKLY', taxMethod: 'GROSS', components: [['MAKAN', 'Uang makan', 'PER_DAY', 20_000]] },
] as const;

async function seedPayroll(companyId: string) {
  if (await prisma.payGrade.count({ where: { companyId } })) return console.log('Payroll demo grades already present.');
  const crypto = new HrCrypto(new AppConfig());
  const gid = new Map<string, string>();
  for (const g of GRADES) {
    const id = uuidv7();
    gid.set(g.code, id);
    await prisma.payGrade.create({ data: { id, companyId, code: g.code, name: g.name, frequency: g.frequency, taxMethod: g.taxMethod, components: { create: g.components.map(([code, label, kind, amount], i) => ({ id: uuidv7(), code, label, kind, amount, sortOrder: i })) } } });
  }
  const admin = await prisma.user.findFirstOrThrow({ where: { username: 'admin' } });
  const positions = new Map((await prisma.hrPosition.findMany({ where: { companyId } })).map((p) => [p.id, p]));
  const people = await prisma.hrEmployee.findMany({ where: { companyId, active: true } });
  const bpjs = { kesehatan: true, jht: true, jkk: true, jkm: true, jp: true, risk: 'SANGAT_RENDAH' };
  const round = (n: number) => Math.round(n / 50_000) * 50_000;
  for (const e of people) {
    const pos = positions.get(e.positionId);
    const level = pos?.level ?? 'Staf';
    const daily = e.employmentType === 'HARIAN';
    const grade = daily ? 'H' : level === 'Direksi' || level === 'Manajer' ? 'IV' : level === 'Supervisor' ? 'III' : e.employmentType === 'MAGANG' || rnd() < 0.4 ? 'I' : 'II';
    const base = { I: 3_700_000, II: 4_500_000, III: 6_500_000, IV: level === 'Direksi' ? 25_000_000 : 12_000_000, H: 0 }[grade];
    const amounts = { basic: daily ? null : `${round(base * (1 + rnd() * 0.25))}.00`, dailyWage: daily ? `${Math.round((140_000 + rnd() * 40_000) / 5_000) * 5_000}.00` : null, overrides: {} };
    const from = e.joinDate > new Date('2026-01-01') ? e.joinDate : new Date('2026-01-01T00:00:00Z');
    await prisma.payProfile.create({ data: { id: uuidv7(), companyId, employeeId: e.id, effectiveFrom: from, gradeId: gid.get(grade)!, frequency: daily ? 'WEEKLY' : 'MONTHLY', taxMethod: grade === 'IV' ? 'GROSS_UP' : 'GROSS', amountsEnc: crypto.seal(JSON.stringify(amounts)), bpjs, reason: 'Data awal (demo)', createdBy: admin.id } });
  }
  console.log(`Payroll demo: ${GRADES.length} grades, ${people.length} salary profiles.`);
}

main()
  .catch((e: unknown) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());


// ── B5: branch locations, taps for the past 60 days, one attendance machine ───────────────────
const LOCATIONS: Record<string, [number, number, number, string[]]> = {
  HO: [-6.2349, 106.9896, 120, ['HP']],
  'DC-CKR': [-6.3059, 107.1531, 150, ['MESIN']],
  'TK-BKS': [-6.2383, 106.9756, 100, ['HP', 'MESIN']],
  'TK-CBT': [-6.2617, 107.0852, 100, ['HP', 'MESIN']],
  'TK-TMB': [-6.2471, 107.0563, 100, ['HP', 'MESIN']],
};
const hm2 = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const at = (date: string, minute: number) => new Date(Date.parse(`${date}T00:00:00+07:00`) + minute * 60_000);

async function seedAttendance(companyId: string) {
  if (await prisma.hrAttendanceEvent.count({ where: { companyId } })) {
    console.log('HR attendance already present — nothing to do.');
    return;
  }
  const branches = await prisma.branch.findMany({ where: { companyId } });
  for (const b of branches) {
    const loc = LOCATIONS[b.code];
    if (loc) await prisma.hrBranchAttendance.upsert({ where: { branchId: b.id }, create: { branchId: b.id, companyId, lat: loc[0], lng: loc[1], radiusM: loc[2], methods: loc[3] }, update: {} });
  }
  const now = new Date(Date.now() + 7 * 3_600_000);
  const today = ymd(now);
  const nowMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  const shifts = new Map((await prisma.hrShift.findMany({ where: { companyId } })).map((x) => [x.id, x]));
  const entries = await prisma.hrScheduleEntry.findMany({ where: { companyId, date: { gte: new Date(plus(today, -60)), lte: new Date(today) }, shiftId: { not: null } } });
  const rows: { id: string; companyId: string; employeeId: string; at: Date; kind: string; source: string; distanceM: number | null; faceScore: number | null }[] = [];
  for (const e of entries) {
    const d = ymd(e.date);
    const sh = shifts.get(e.shiftId!)!;
    const start = hm2(sh.start);
    let end = hm2(sh.end);
    if (end <= start) end += 1440;
    const r = rnd();
    if (r < 0.03) continue; // alpa
    const inMin = start - 25 + Math.floor(rnd() * 25) + (r < 0.15 ? 8 + Math.floor(rnd() * 30) : 0); // ~12% late
    if (d === today && inMin > nowMin) continue;
    const phone = rnd() < 0.7;
    rows.push({ id: uuidv7(), companyId, employeeId: e.employeeId, at: at(d, inMin), kind: 'IN', source: phone ? 'HP' : 'MESIN', distanceM: phone ? Math.floor(rnd() * 60) : null, faceScore: phone ? 0.85 + rnd() * 0.14 : null });
    if (rnd() < 0.04) continue; // lupa absen pulang
    const outMin = end + Math.floor(rnd() * 20) - (rnd() < 0.05 ? 40 : 0) + (rnd() < 0.08 ? 60 + Math.floor(rnd() * 90) : 0);
    if (d === today || at(d, outMin) > new Date()) continue;
    rows.push({ id: uuidv7(), companyId, employeeId: e.employeeId, at: at(d, outMin), kind: 'OUT', source: phone ? 'HP' : 'MESIN', distanceM: phone ? Math.floor(rnd() * 60) : null, faceScore: phone ? 0.85 + rnd() * 0.14 : null });
  }
  for (let i = 0; i < rows.length; i += 1000) await prisma.hrAttendanceEvent.createMany({ data: rows.slice(i, i + 1000) });

  // One file-import machine at the warehouse with a mapped and an unmapped PIN.
  const dc = branches.find((b) => b.code === 'DC-CKR');
  if (dc) {
    const id = uuidv7();
    await prisma.hrDevice.create({ data: { id, companyId, code: 'MSN-CKR-01', model: 'ZKTeco K40', branchId: dc.id, method: 'FILE', lastSeenAt: new Date() } });
    const staff = await prisma.hrEmployee.findMany({ where: { companyId, branchId: dc.id, active: true }, orderBy: { code: 'asc' }, take: 6 });
    for (const [i, e] of staff.entries()) await prisma.hrMachinePin.create({ data: { deviceId: id, pin: String(101 + i), companyId, employeeId: e.id, nameOnDevice: e.name.split(' ')[0]!.toUpperCase() } });
    await prisma.hrMachinePin.create({ data: { deviceId: id, pin: '199', companyId, employeeId: null, nameOnDevice: 'TAMU' } });
  }
  console.log(`HR attendance: ${rows.length} taps, ${Object.keys(LOCATIONS).length} branch locations, 1 machine.`);
}


// ── B6: leave types (HR edits them; the demo starts from these) and a few requests ─────────────
type LT = [code: string, name: string, color: string, quota: number | null, label: string, deducts: boolean, proof: string, applies: 'SEMUA' | 'L' | 'P', eligible: number, prorata: boolean, carry: number, carryExp: string | null, neg: boolean, half: boolean, notice: number, maxC: number | null, active: boolean, note: string];
const LEAVE_TYPES: LT[] = [
  ['TAHUNAN', 'Cuti tahunan', '#7DB213', 12, '12 hari / tahun', true, 'tidak', 'SEMUA', 12, true, 6, '03-31', false, true, 3, 6, true, 'prorata · sisa dibawa 6 hari'],
  ['SAKIT', 'Sakit', '#2F6FE4', null, 'sesuai surat', false, 'surat dokter > 1 hari', 'SEMUA', 0, false, 0, null, false, false, 0, null, true, 'surat boleh menyusul 3 hari'],
  ['NIKAH', 'Menikah', '#A16207', 3, '3 hari', false, 'undangan / buku nikah', 'SEMUA', 0, false, 0, null, false, false, 7, 3, true, 'UU 13/2003 ps. 93'],
  ['NIKAH_ANAK', 'Menikahkan anak', '#A16207', 2, '2 hari', false, 'undangan', 'SEMUA', 0, false, 0, null, false, false, 7, 2, true, ''],
  ['ISTRI_MELAHIRKAN', 'Istri melahirkan / keguguran', '#A16207', 2, '2 hari', false, 'surat bidan / RS', 'L', 0, false, 0, null, false, false, 0, 2, true, ''],
  ['DUKA', 'Duka keluarga inti', '#A16207', 2, '2 hari', false, 'tidak wajib', 'SEMUA', 0, false, 0, null, false, false, 0, 2, true, 'suami/istri, orang tua, mertua, anak'],
  ['MELAHIRKAN', 'Melahirkan', '#BE185D', 90, '3 bulan', false, 'surat dokter / bidan', 'P', 0, false, 0, null, false, false, 30, 90, true, '1,5 bln sebelum & sesudah'],
  ['BERSAMA', 'Cuti bersama', '#5B6270', null, 'ikut kalender', true, '—', 'SEMUA', 0, false, 0, null, true, false, 0, null, true, 'diambil dari kalender libur'],
  ['TANPA_UPAH', 'Izin tanpa upah', '#5B6270', 5, 'maks 5 hari', false, 'alasan', 'SEMUA', 0, false, 0, null, false, false, 1, 5, true, 'dipotong di penggajian (HRD-2)'],
];

async function seedLeave(companyId: string) {
  if (await prisma.hrLeaveType.count({ where: { companyId } })) {
    console.log('HR leave already present — nothing to do.');
    return;
  }
  const ids = new Map<string, string>();
  for (const [code, name, color, quota, label, deducts, proof, applies, eligible, prorata, carry, carryExp, neg, half, notice, maxC, active, note] of LEAVE_TYPES) {
    const id = uuidv7();
    ids.set(code, id);
    await prisma.hrLeaveType.create({ data: { id, companyId, code, name, color, quotaDays: quota, quotaLabel: label, deductsAnnual: deducts, proof, appliesTo: applies, eligibleAfterMonths: eligible, prorata, carryMax: carry, carryExpires: carryExp, allowNegative: neg, allowHalfDay: half, noticeDays: notice, maxConsecutive: maxC, active, note } });
  }
  const today = ymd(new Date(Date.now() + 7 * 3_600_000));
  const emp = async (name: string) => prisma.hrEmployee.findFirst({ where: { companyId, name } });
  const req = async (employeeId: string, typeCode: string, from: string, to: string, days: number, status: 'MENUNGGU' | 'DISETUJUI', steps: object[], reason: string) => {
    const id = uuidv7();
    await prisma.hrRequest.create({
      data: { id, companyId, kind: 'CUTI', employeeId, status, reason, payload: { leave: { leaveTypeId: ids.get(typeCode)!, from, to, days, halfDay: false, attachment: null } }, steps, waitingRole: status === 'MENUNGGU' ? 'ATASAN' : null, waitingApproverId: status === 'MENUNGGU' ? ((steps[0] as { approverId: string | null }).approverId ?? null) : null, dateFrom: new Date(from), dateTo: new Date(to), closedAt: status === 'DISETUJUI' ? new Date() : null },
    });
    return id;
  };
  const at = new Date().toISOString();
  const dewi = await emp('Dewi Santika');
  if (dewi) {
    const from = plus(today, 8);
    const to = plus(today, 9);
    const id = await req(dewi.id, 'TAHUNAN', from, to, 2, 'MENUNGGU', [{ role: 'ATASAN', approverId: dewi.supervisorId, decision: null, at: null, note: null }], 'Acara keluarga di Bandung');
    await prisma.hrLeaveLedger.create({ data: { id: uuidv7(), companyId, employeeId: dewi.id, leaveTypeId: ids.get('TAHUNAN')!, date: new Date(today), amount: -2, kind: 'PENDING', note: `Cuti tahunan ${from} – ${to} (menunggu)`, byName: dewi.name, requestId: id } });
  }
  const others = await prisma.hrEmployee.findMany({ where: { companyId, active: true, name: { not: 'Dewi Santika' } }, orderBy: { code: 'asc' }, skip: 5, take: 2 });
  if (others[0]) await req(others[0].id, 'SAKIT', today, plus(today, 1), 2, 'DISETUJUI', [{ role: 'ATASAN', approverId: others[0].supervisorId, decision: 'SETUJU', at, note: null }], 'Demam, surat dokter menyusul');
  if (others[1]) {
    const from = plus(today, -20);
    const to = plus(today, -19);
    const id = await req(others[1].id, 'TAHUNAN', from, to, 2, 'DISETUJUI', [{ role: 'ATASAN', approverId: others[1].supervisorId, decision: 'SETUJU', at, note: null }], 'Pulang kampung');
    await prisma.hrLeaveLedger.create({ data: { id: uuidv7(), companyId, employeeId: others[1].id, leaveTypeId: ids.get('TAHUNAN')!, date: new Date(from), amount: -2, kind: 'USE', note: `Cuti tahunan ${from} – ${to}`, byName: 'Sistem', requestId: id } });
  }
  console.log(`HR leave: ${LEAVE_TYPES.length} leave types, 3 requests.`);
}
