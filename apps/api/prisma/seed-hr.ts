/**
 * M10 B3: demo HRD data for the seeded company — departments, positions and ~60 employees with
 * sealed (fake) sensitive data. Idempotent: does nothing if the company already has HR departments.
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
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.replace(/\?.*$/, ''), options: '-c timezone=UTC' }) });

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
    console.log('HR demo data already present — nothing to do.');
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
}

main()
  .catch((e: unknown) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
