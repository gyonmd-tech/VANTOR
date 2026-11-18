import {
  addDays,
  hm,
  weekday,
  type AccessLogDto,
  type AttendanceEventDto,
  type CustomFieldDto,
  type DepartmentDto,
  type DeviceDto,
  type HrEmployeeDto,
  type EmploymentType,
  type HolidayDto,
  type HrBranchDto,
  type LeaveLedgerEntryDto,
  type LeaveTypeDto,
  type MachinePinDto,
  type PositionDto,
  type HrRequestDto,
  type ScheduleEntryDto,
  type ShiftDto,
} from '@vantor/contracts';

/**
 * Sample data for the frontend phase (ADR-039): deterministic (seeded), built around "today" so the
 * board, schedule and history always look current. Never sent to the server.
 */

export type HrFixtures = {
  today: string;
  branches: HrBranchDto[];
  departments: DepartmentDto[];
  positions: PositionDto[];
  shifts: ShiftDto[];
  holidays: HolidayDto[];
  employees: HrEmployeeDto[];
  schedule: ScheduleEntryDto[];
  events: AttendanceEventDto[];
  leaveTypes: LeaveTypeDto[];
  ledger: LeaveLedgerEntryDto[];
  requests: HrRequestDto[];
  devices: DeviceDto[];
  pins: MachinePinDto[];
  customFields: CustomFieldDto[];
  accessLog: AccessLogDto[];
};

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const BRANCHES: HrBranchDto[] = [
  { id: 'br-pusat', code: 'PUSAT', name: 'Kantor pusat', lat: -6.1865, lng: 106.8227, radiusM: 100, methods: ['HP'] },
  { id: 'br-bks', code: 'TK-BKS', name: 'Toko Bekasi', lat: -6.2383, lng: 106.9756, radiusM: 100, methods: ['HP', 'MESIN'] },
  { id: 'br-cbt', code: 'TK-CBT', name: 'Toko Cibitung', lat: -6.2617, lng: 107.0852, radiusM: 100, methods: ['HP', 'MESIN'] },
  { id: 'br-ckr', code: 'DC-CKR', name: 'Gudang Cikarang', lat: -6.3059, lng: 107.1531, radiusM: 150, methods: ['MESIN'] },
];

export const DEPARTMENTS: DepartmentDto[] = [
  { id: 'dp-dir', name: 'Direksi', parentId: null, color: '#0F141B', headEmployeeId: null },
  { id: 'dp-ops', name: 'Operasional', parentId: 'dp-dir', color: '#1F7A4D', headEmployeeId: null },
  { id: 'dp-gd', name: 'Gudang', parentId: 'dp-ops', color: '#1F7A4D', headEmployeeId: null },
  { id: 'dp-dist', name: 'Distribusi', parentId: 'dp-ops', color: '#B42318', headEmployeeId: null },
  { id: 'dp-toko', name: 'Toko', parentId: 'dp-ops', color: '#7DB213', headEmployeeId: null },
  { id: 'dp-fin', name: 'Keuangan', parentId: 'dp-dir', color: '#6447B5', headEmployeeId: null },
  { id: 'dp-pur', name: 'Purchasing', parentId: 'dp-fin', color: '#C2410C', headEmployeeId: null },
  { id: 'dp-hr', name: 'HRD', parentId: 'dp-dir', color: '#A16207', headEmployeeId: null },
  { id: 'dp-sales', name: 'Penjualan', parentId: 'dp-dir', color: '#2F5BD3', headEmployeeId: null },
];

export const SHIFTS: ShiftDto[] = [
  { id: 'sh-p', code: 'P', name: 'Pagi', start: '07:00', end: '15:00', breakStart: '11:30', breakMinutes: 60, color: '#7DB213' },
  { id: 'sh-s', code: 'S', name: 'Siang', start: '14:00', end: '22:00', breakStart: '18:00', breakMinutes: 60, color: '#2F6FE4' },
  { id: 'sh-m', code: 'M', name: 'Middle', start: '10:00', end: '18:00', breakStart: '13:00', breakMinutes: 60, color: '#A16207' },
  { id: 'sh-k', code: 'K', name: 'Kantor', start: '08:00', end: '17:00', breakStart: '12:00', breakMinutes: 60, color: '#6447B5' },
  { id: 'sh-g', code: 'G', name: 'Gudang', start: '08:00', end: '17:00', breakStart: '12:00', breakMinutes: 60, color: '#1F7A4D' },
  { id: 'sh-l', code: 'L', name: 'Lapangan', start: '07:30', end: '16:30', breakStart: '12:00', breakMinutes: 60, color: '#B42318' },
  { id: 'sh-n', code: 'N', name: 'Malam', start: '22:00', end: '06:00', breakStart: '02:00', breakMinutes: 60, color: '#0F141B' },
  { id: 'sh-o', code: 'O', name: 'Opname', start: '17:00', end: '21:00', breakStart: null, breakMinutes: 0, color: '#4338CA', overtime: true },
];

/** National holidays & joint leave for the sample year (approximate; HR fills the real list). */
function holidays(year: number): HolidayDto[] {
  const n = (md: string, name: string, kind: HolidayDto['kind'] = 'NASIONAL') => ({ date: `${year}-${md}`, name, kind });
  return [
    n('01-01', 'Tahun Baru'),
    n('02-17', 'Tahun Baru Imlek'),
    n('03-19', 'Hari Suci Nyepi'),
    n('03-20', 'Idul Fitri'),
    n('03-21', 'Idul Fitri'),
    n('04-03', 'Wafat Yesus Kristus'),
    n('05-01', 'Hari Buruh'),
    n('05-14', 'Kenaikan Yesus Kristus'),
    n('05-27', 'Idul Adha'),
    n('05-31', 'Waisak'),
    n('06-01', 'Hari Lahir Pancasila'),
    n('06-16', 'Tahun Baru Islam'),
    n('08-17', 'Hari Kemerdekaan'),
    n('08-25', 'Maulid Nabi'),
    n('12-24', 'Cuti bersama Natal', 'CUTI_BERSAMA'),
    n('12-25', 'Natal'),
  ];
}

export const LEAVE_TYPES: LeaveTypeDto[] = [
  { id: 'lt-tahunan', code: 'TAHUNAN', name: 'Cuti tahunan', color: '#7DB213', quotaDays: 12, quotaLabel: '12 hari / tahun', deductsAnnual: true, proof: 'tidak', appliesTo: 'SEMUA', eligibleAfterMonths: 12, prorata: true, carryMax: 6, carryExpires: '03-31', allowNegative: false, allowHalfDay: true, noticeDays: 3, maxConsecutive: 6, active: true, note: 'prorata · sisa dibawa 6 hari' },
  { id: 'lt-sakit', code: 'SAKIT', name: 'Sakit', color: '#2F6FE4', quotaDays: null, quotaLabel: 'sesuai surat', deductsAnnual: false, proof: 'surat dokter > 1 hari', appliesTo: 'SEMUA', eligibleAfterMonths: 0, prorata: false, carryMax: 0, carryExpires: null, allowNegative: false, allowHalfDay: false, noticeDays: 0, maxConsecutive: null, active: true, note: 'surat boleh menyusul 3 hari' },
  { id: 'lt-nikah', code: 'NIKAH', name: 'Menikah', color: '#A16207', quotaDays: 3, quotaLabel: '3 hari', deductsAnnual: false, proof: 'undangan / buku nikah', appliesTo: 'SEMUA', eligibleAfterMonths: 0, prorata: false, carryMax: 0, carryExpires: null, allowNegative: false, allowHalfDay: false, noticeDays: 7, maxConsecutive: 3, active: true, note: 'UU 13/2003 ps. 93' },
  { id: 'lt-nikah-anak', code: 'NIKAH_ANAK', name: 'Menikahkan anak', color: '#A16207', quotaDays: 2, quotaLabel: '2 hari', deductsAnnual: false, proof: 'undangan', appliesTo: 'SEMUA', eligibleAfterMonths: 0, prorata: false, carryMax: 0, carryExpires: null, allowNegative: false, allowHalfDay: false, noticeDays: 7, maxConsecutive: 2, active: true, note: '' },
  { id: 'lt-istri', code: 'ISTRI_MELAHIRKAN', name: 'Istri melahirkan / keguguran', color: '#A16207', quotaDays: 2, quotaLabel: '2 hari', deductsAnnual: false, proof: 'surat bidan / RS', appliesTo: 'L', eligibleAfterMonths: 0, prorata: false, carryMax: 0, carryExpires: null, allowNegative: false, allowHalfDay: false, noticeDays: 0, maxConsecutive: 2, active: true, note: '' },
  { id: 'lt-duka', code: 'DUKA', name: 'Duka keluarga inti', color: '#A16207', quotaDays: 2, quotaLabel: '2 hari', deductsAnnual: false, proof: 'tidak wajib', appliesTo: 'SEMUA', eligibleAfterMonths: 0, prorata: false, carryMax: 0, carryExpires: null, allowNegative: false, allowHalfDay: false, noticeDays: 0, maxConsecutive: 2, active: true, note: 'suami/istri, orang tua, mertua, anak' },
  { id: 'lt-duka-rumah', code: 'DUKA_RUMAH', name: 'Duka anggota serumah', color: '#A16207', quotaDays: 1, quotaLabel: '1 hari', deductsAnnual: false, proof: 'tidak wajib', appliesTo: 'SEMUA', eligibleAfterMonths: 0, prorata: false, carryMax: 0, carryExpires: null, allowNegative: false, allowHalfDay: false, noticeDays: 0, maxConsecutive: 1, active: true, note: '' },
  { id: 'lt-melahirkan', code: 'MELAHIRKAN', name: 'Melahirkan', color: '#BE185D', quotaDays: 90, quotaLabel: '3 bulan', deductsAnnual: false, proof: 'surat dokter / bidan', appliesTo: 'P', eligibleAfterMonths: 0, prorata: false, carryMax: 0, carryExpires: null, allowNegative: false, allowHalfDay: false, noticeDays: 30, maxConsecutive: 90, active: true, note: '1,5 bln sebelum & sesudah' },
  { id: 'lt-haid', code: 'HAID', name: 'Haid hari pertama', color: '#BE185D', quotaDays: 24, quotaLabel: '2 hari / bulan', deductsAnnual: false, proof: 'tidak wajib', appliesTo: 'P', eligibleAfterMonths: 0, prorata: false, carryMax: 0, carryExpires: null, allowNegative: false, allowHalfDay: false, noticeDays: 0, maxConsecutive: 2, active: false, note: 'nonaktif — kebijakan perusahaan' },
  { id: 'lt-bersama', code: 'BERSAMA', name: 'Cuti bersama', color: '#5B6270', quotaDays: null, quotaLabel: 'ikut kalender', deductsAnnual: true, proof: '—', appliesTo: 'SEMUA', eligibleAfterMonths: 0, prorata: false, carryMax: 0, carryExpires: null, allowNegative: true, allowHalfDay: false, noticeDays: 0, maxConsecutive: null, active: true, note: 'diambil dari kalender libur' },
  { id: 'lt-tanpa-upah', code: 'TANPA_UPAH', name: 'Izin tanpa upah', color: '#5B6270', quotaDays: 5, quotaLabel: 'maks 5 hari', deductsAnnual: false, proof: 'alasan', appliesTo: 'SEMUA', eligibleAfterMonths: 0, prorata: false, carryMax: 0, carryExpires: null, allowNegative: false, allowHalfDay: false, noticeDays: 1, maxConsecutive: 5, active: true, note: 'dipotong di penggajian (HRD-2)' },
];

type Seat = { dept: string; branch: string; position: string; level: string; pattern: Pattern; count: number; type?: EmploymentType[] };
type Pattern = 'toko' | 'kantor' | 'gudang' | 'lapangan' | 'satpam' | 'paruh';

/** Positions per unit; `count` = people in the sample (128 total). */
const SEATS: Seat[] = [
  { dept: 'dp-dir', branch: 'br-pusat', position: 'Direktur', level: 'V', pattern: 'kantor', count: 1, type: ['PKWTT'] },
  { dept: 'dp-dir', branch: 'br-pusat', position: 'Sekretaris', level: 'III-A', pattern: 'kantor', count: 1 },
  { dept: 'dp-hr', branch: 'br-pusat', position: 'Manajer HRD', level: 'IV-B', pattern: 'kantor', count: 1, type: ['PKWTT'] },
  { dept: 'dp-hr', branch: 'br-pusat', position: 'Staf HRD', level: 'III-A', pattern: 'kantor', count: 3 },
  { dept: 'dp-fin', branch: 'br-pusat', position: 'Manajer Keuangan', level: 'IV-B', pattern: 'kantor', count: 1, type: ['PKWTT'] },
  { dept: 'dp-fin', branch: 'br-pusat', position: 'Staf Keuangan', level: 'III-A', pattern: 'kantor', count: 4 },
  { dept: 'dp-pur', branch: 'br-pusat', position: 'Staf Purchasing', level: 'II-B', pattern: 'kantor', count: 5 },
  { dept: 'dp-sales', branch: 'br-pusat', position: 'Manajer Penjualan', level: 'IV-B', pattern: 'kantor', count: 1, type: ['PKWTT'] },
  { dept: 'dp-sales', branch: 'br-pusat', position: 'Admin Penjualan', level: 'III-A', pattern: 'kantor', count: 4 },
  { dept: 'dp-sales', branch: 'br-pusat', position: 'Salesman', level: 'II-B', pattern: 'lapangan', count: 12 },
  { dept: 'dp-ops', branch: 'br-pusat', position: 'Manajer Operasional', level: 'IV-B', pattern: 'kantor', count: 1, type: ['PKWTT'] },
  { dept: 'dp-ops', branch: 'br-pusat', position: 'Staf Operasional', level: 'III-A', pattern: 'kantor', count: 5 },
  { dept: 'dp-toko', branch: 'br-bks', position: 'Kepala Toko', level: 'IV-A', pattern: 'kantor', count: 1, type: ['PKWTT'] },
  { dept: 'dp-toko', branch: 'br-bks', position: 'Kasir', level: 'III-A', pattern: 'toko', count: 3 },
  { dept: 'dp-toko', branch: 'br-bks', position: 'Pramuniaga', level: 'I-B', pattern: 'toko', count: 3 },
  { dept: 'dp-toko', branch: 'br-bks', position: 'Satpam', level: 'II-A', pattern: 'satpam', count: 1 },
  { dept: 'dp-toko', branch: 'br-bks', position: 'Staf gudang toko', level: 'II-A', pattern: 'toko', count: 1 },
  { dept: 'dp-toko', branch: 'br-bks', position: 'Pramuniaga paruh waktu', level: 'I-A', pattern: 'paruh', count: 1, type: ['HARIAN'] },
  { dept: 'dp-toko', branch: 'br-cbt', position: 'Kasir', level: 'III-A', pattern: 'toko', count: 4 },
  { dept: 'dp-toko', branch: 'br-cbt', position: 'Pramuniaga', level: 'I-B', pattern: 'toko', count: 14 },
  { dept: 'dp-toko', branch: 'br-cbt', position: 'Satpam', level: 'II-A', pattern: 'satpam', count: 2 },
  { dept: 'dp-gd', branch: 'br-ckr', position: 'Kepala Gudang', level: 'IV-A', pattern: 'gudang', count: 1, type: ['PKWTT'] },
  { dept: 'dp-gd', branch: 'br-ckr', position: 'Staf Gudang', level: 'II-B', pattern: 'gudang', count: 30 },
  { dept: 'dp-gd', branch: 'br-ckr', position: 'Buruh harian', level: '—', pattern: 'gudang', count: 6, type: ['HARIAN'] },
  { dept: 'dp-gd', branch: 'br-ckr', position: 'Magang gudang', level: 'I-A', pattern: 'gudang', count: 2, type: ['MAGANG'] },
  { dept: 'dp-dist', branch: 'br-ckr', position: 'Kepala Distribusi', level: 'IV-A', pattern: 'gudang', count: 1, type: ['PKWTT'] },
  { dept: 'dp-dist', branch: 'br-ckr', position: 'Sopir', level: 'II-A', pattern: 'lapangan', count: 10 },
  { dept: 'dp-dist', branch: 'br-ckr', position: 'Kenek', level: 'I-B', pattern: 'lapangan', count: 9 },
];

const FIRST_L = ['Agus', 'Budi', 'Doni', 'Hendra', 'Rizky', 'Yoga', 'Bayu', 'Fajar', 'Rudi', 'Wawan', 'Yusuf', 'Dimas', 'Eko', 'Gilang', 'Hari', 'Irfan', 'Joko', 'Kevin', 'Lukman', 'Made', 'Nanda', 'Oki', 'Putra', 'Rama', 'Sigit', 'Teguh', 'Udin', 'Wahyu', 'Yogi', 'Zaki', 'Arif', 'Bagas', 'Candra', 'Dedi', 'Erwin'];
const FIRST_P = ['Dewi', 'Siti', 'Nur', 'Rina', 'Lina', 'Fitri', 'Sari', 'Andini', 'Rini', 'Ayu', 'Citra', 'Dian', 'Eka', 'Fani', 'Gita', 'Hana', 'Indah', 'Juli', 'Kartika', 'Lestari', 'Maya', 'Novi', 'Putri', 'Ratna', 'Sinta', 'Tari', 'Umi', 'Vina', 'Wulan', 'Yuni'];
const LAST = ['Santika', 'Prasetyo', 'Hartono', 'Lestari', 'Ramadhan', 'Aini', 'Saputra', 'Pratama', 'Marlina', 'Gunawan', 'Wijaya', 'Handayani', 'Anggraini', 'Kurniawan', 'Wulandari', 'Nugroho', 'Setiawan', 'Arifin', 'Kusuma', 'Kartika', 'Hidayat', 'Siregar', 'Nasution', 'Sihombing', 'Purnama', 'Susanto', 'Hakim', 'Firmansyah', 'Maulana', 'Permata'];

/** People the mockups name, pinned to their seat (index within that seat's count). */
const NAMED: { position: string; branch: string; idx: number; name: string; gender: 'L' | 'P' }[] = [
  { position: 'Manajer HRD', branch: 'br-pusat', idx: 0, name: 'Rini Kartika', gender: 'P' },
  { position: 'Kepala Toko', branch: 'br-bks', idx: 0, name: 'Fitri Handayani', gender: 'P' },
  { position: 'Kasir', branch: 'br-bks', idx: 0, name: 'Dewi Santika', gender: 'P' },
  { position: 'Kasir', branch: 'br-bks', idx: 1, name: 'Rina Anggraini', gender: 'P' },
  { position: 'Kasir', branch: 'br-bks', idx: 2, name: 'Yoga Pratama', gender: 'L' },
  { position: 'Pramuniaga', branch: 'br-bks', idx: 0, name: 'Nur Aini', gender: 'P' },
  { position: 'Pramuniaga', branch: 'br-bks', idx: 1, name: 'Doni Saputra', gender: 'L' },
  { position: 'Pramuniaga', branch: 'br-bks', idx: 2, name: 'Sari Wulandari', gender: 'P' },
  { position: 'Satpam', branch: 'br-bks', idx: 0, name: 'Hendra Wijaya', gender: 'L' },
  { position: 'Staf gudang toko', branch: 'br-bks', idx: 0, name: 'Bayu Kurniawan', gender: 'L' },
  { position: 'Staf Gudang', branch: 'br-ckr', idx: 0, name: 'Agus Prasetyo', gender: 'L' },
  { position: 'Sopir', branch: 'br-ckr', idx: 0, name: 'Budi Hartono', gender: 'L' },
  { position: 'Buruh harian', branch: 'br-ckr', idx: 0, name: 'Rudi Gunawan', gender: 'L' },
  { position: 'Kepala Gudang', branch: 'br-ckr', idx: 0, name: 'Wawan Setiawan', gender: 'L' },
  { position: 'Kepala Distribusi', branch: 'br-ckr', idx: 0, name: 'Yusuf Arifin', gender: 'L' },
  { position: 'Admin Penjualan', branch: 'br-pusat', idx: 0, name: 'Siti Lestari', gender: 'P' },
  { position: 'Staf Purchasing', branch: 'br-pusat', idx: 0, name: 'Rizky Ramadhan', gender: 'L' },
  { position: 'Staf Keuangan', branch: 'br-pusat', idx: 0, name: 'Lina Marlina', gender: 'P' },
  { position: 'Pramuniaga', branch: 'br-cbt', idx: 0, name: 'Fajar Nugroho', gender: 'L' },
  { position: 'Direktur', branch: 'br-pusat', idx: 0, name: 'Hendro Gunawan', gender: 'L' },
];

export const MOCK_ME_NAME = 'Dewi Santika';

export function buildFixtures(today: string): HrFixtures {
  const r = rng(20261117);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)]!;
  const year = Number(today.slice(0, 4));

  // Positions & employees ------------------------------------------------------------------
  const positions: PositionDto[] = [];
  const employees: HrEmployeeDto[] = [];
  const patternOf = new Map<string, Pattern>();
  const used = new Set<string>(NAMED.map((n) => n.name));
  let seq = 1;
  for (const s of SEATS) {
    let pos = positions.find((p) => p.name === s.position && p.departmentId === s.dept);
    if (!pos) {
      pos = { id: `ps-${positions.length + 1}`, name: s.position, level: s.level, departmentId: s.dept, seats: 0 };
      positions.push(pos);
    }
    const open = (s.position === 'Kasir' && s.branch === 'br-bks') || (s.position === 'Staf Gudang' && s.branch === 'br-ckr') || s.position === 'Salesman' ? 1 : 0;
    pos.seats += s.count + open;
    for (let i = 0; i < s.count; i++) {
      const named = NAMED.find((n) => n.position === s.position && n.branch === s.branch && n.idx === i);
      let name = named?.name;
      const gender = named?.gender ?? (r() < 0.45 ? 'P' : 'L');
      while (!name || (used.has(name) && !named)) name = `${pick(gender === 'P' ? FIRST_P : FIRST_L)} ${pick(LAST)}`;
      used.add(name);
      const type: EmploymentType = s.type ? pick(s.type) : r() < 0.62 ? 'PKWTT' : 'PKWT';
      const tenureDays = Math.floor(60 + r() * 2400);
      const joinDate = addDays(today, -tenureDays);
      const branch = BRANCHES.find((b) => b.id === s.branch)!;
      const contractEnd = addDays(today, Math.floor(20 + r() * 300));
      const id = `em-${String(seq).padStart(3, '0')}`;
      const nik = `3${Math.floor(1e14 + r() * 8.9e14)}`.slice(0, 16);
      employees.push({
        id,
        code: `EMP-${String(seq).padStart(4, '0')}`,
        name,
        gender,
        birthDate: addDays(today, -Math.floor((20 + r() * 30) * 365)),
        phone: `08${Math.floor(1e9 + r() * 8.9e9)}`,
        email: null,
        branchId: s.branch,
        departmentId: s.dept,
        positionId: pos.id,
        supervisorId: null,
        employmentType: type,
        joinDate,
        contract: type === 'PKWT' ? { no: r() < 0.5 ? 1 : 2, start: addDays(contractEnd, -365), end: contractEnd } : null,
        probationEnd: null,
        active: true,
        userId: r() < 0.7 ? `us-${id}` : null,
        methods: branch.methods,
        machinePin: branch.methods.includes('MESIN') ? String(100 + seq).padStart(4, '0') : null,
        workPatternId: s.pattern,
        sensitive: { nik, npwp: r() < 0.8 ? `${Math.floor(1e14 + r() * 8.9e14)}`.slice(0, 15) : null, bankName: pick(['BCA', 'Mandiri', 'BRI', 'BNI']), bankAccount: `${Math.floor(1e9 + r() * 8.9e9)}`, address: `Jl. ${pick(LAST)} No. ${1 + Math.floor(r() * 120)}, ${branch.name.replace(/^(Toko|Gudang|Kantor) /, '')}`, ptkp: pick(['TK/0', 'TK/0', 'K/0', 'K/1', 'K/2'] as const) },
        custom: { seragam: pick(['S', 'M', 'L', 'XL']), golongan_darah: r() < 0.6 ? pick(['A', 'B', 'AB', 'O']) : null },
      });
      patternOf.set(id, s.pattern);
      seq++;
    }
  }

  // Pin the stories the mockups tell -------------------------------------------------------
  const byName = (n: string) => employees.find((e) => e.name === n)!;
  const dewi = byName('Dewi Santika');
  Object.assign(dewi, { code: 'EMP-0042', joinDate: addDays(today, -532), employmentType: 'PKWT', contract: { no: 2, start: addDays(today, -352), end: addDays(today, 13) }, userId: 'us-dewi', phone: '081234564471' });
  dewi.sensitive = { ...dewi.sensitive, nik: '3174012345670012', bankName: 'BCA', bankAccount: '1234564471', ptkp: 'TK/0' };
  const lina = byName('Lina Marlina');
  Object.assign(lina, { joinDate: addDays(today, -95), employmentType: 'PKWTT', contract: null, probationEnd: addDays(today, 31) });
  const rizky = byName('Rizky Ramadhan');
  Object.assign(rizky, { joinDate: addDays(today, -120), employmentType: 'PKWTT', contract: null, probationEnd: addDays(today, 15) });
  Object.assign(byName('Budi Hartono'), { employmentType: 'PKWT', contract: { no: 1, start: addDays(today, -341), end: addDays(today, 24) } });
  Object.assign(byName('Agus Prasetyo'), { employmentType: 'PKWT', contract: { no: 2, start: addDays(today, -348), end: addDays(today, 17) } });
  byName('Siti Lestari').employmentType = 'PKWT';
  byName('Siti Lestari').contract = { no: 1, start: addDays(today, -337), end: addDays(today, 28) };
  // Andini rejoins later (KaryawanBaru mockup) — not an active employee here.

  // Supervisors & department heads
  const head = (posName: string, branch?: string) => employees.find((e) => positions.find((p) => p.id === e.positionId)?.name === posName && (!branch || e.branchId === branch));
  const dir = head('Direktur')!;
  const leads: Record<string, HrEmployeeDto | undefined> = {
    'dp-dir': dir,
    'dp-hr': head('Manajer HRD'),
    'dp-fin': head('Manajer Keuangan'),
    'dp-pur': head('Manajer Keuangan'),
    'dp-sales': head('Manajer Penjualan'),
    'dp-ops': head('Manajer Operasional'),
    'dp-gd': head('Kepala Gudang'),
    'dp-dist': head('Kepala Distribusi'),
  };
  const tokoBks = head('Kepala Toko', 'br-bks');
  for (const e of employees) {
    const lead = e.departmentId === 'dp-toko' ? (e.branchId === 'br-bks' ? tokoBks : undefined) : leads[e.departmentId];
    e.supervisorId = lead && lead.id !== e.id ? lead.id : e.id === dir.id ? null : ['Manajer HRD', 'Manajer Keuangan', 'Manajer Penjualan', 'Manajer Operasional'].includes(positions.find((p) => p.id === e.positionId)!.name) ? dir.id : (leads['dp-ops']?.id ?? null);
  }
  if (tokoBks) tokoBks.supervisorId = leads['dp-ops']?.id ?? null;
  const departments = DEPARTMENTS.map((d) => ({ ...d, headEmployeeId: d.id === 'dp-toko' ? (tokoBks?.id ?? null) : (leads[d.id]?.id ?? null) }));

  // Schedule (60 days back, 45 ahead) ------------------------------------------------------
  const allHolidays = [...holidays(year - 1), ...holidays(year), ...holidays(year + 1)];
  const isHoliday = new Set(allHolidays.map((h) => h.date));
  const from = addDays(today, -60);
  const to = addDays(today, 45);
  const schedule: ScheduleEntryDto[] = [];
  const shiftFor = (pattern: Pattern, idx: number, date: string): string | null => {
    const w = weekday(date);
    const dayN = Math.round((Date.parse(date) - Date.parse('2026-01-05')) / 86_400_000);
    switch (pattern) {
      case 'kantor':
        return w <= 4 ? 'sh-k' : null;
      case 'gudang':
        return w <= 5 ? 'sh-g' : null;
      case 'lapangan':
        return w <= 5 ? 'sh-l' : null;
      case 'paruh':
        return [0, 2, 4, 5].includes(w) ? 'sh-m' : null;
      case 'satpam':
        return (dayN + idx) % 7 === 3 ? null : Math.floor((dayN + idx) / 7) % 2 === 0 ? 'sh-p' : 'sh-n';
      case 'toko': {
        const off = (dayN + idx * 3) % 7;
        if (off === 5 || off === 6) return null;
        return Math.floor((dayN + idx) / 7) % 2 === 0 ? (idx % 2 ? 'sh-s' : 'sh-p') : idx % 2 ? 'sh-p' : 'sh-s';
      }
    }
  };
  employees.forEach((e, idx) => {
    for (let d = from; d <= to; d = addDays(d, 1)) schedule.push({ employeeId: e.id, date: d, shiftId: isHoliday.has(d) ? null : shiftFor(patternOf.get(e.id)!, idx, d) });
  });
  // Dewi's week: Mon–Tue morning, Wed–Fri afternoon, weekend off (JadwalSaya mockup).
  const monday = addDays(today, -weekday(today));
  ['sh-p', 'sh-p', 'sh-s', 'sh-s', 'sh-s', null, null].forEach((sh, i) => {
    const row = schedule.find((s) => s.employeeId === dewi.id && s.date === addDays(monday, i));
    if (row) row.shiftId = sh;
  });
  // The preview always lets Dewi try clocking in today, whatever weekday it is.
  const dewiToday = schedule.find((s) => s.employeeId === dewi.id && s.date === today);
  if (dewiToday && !dewiToday.shiftId && !isHoliday.has(today)) dewiToday.shiftId = 'sh-p';

  // Leave types, ledger, requests -----------------------------------------------------------
  const ledger: LeaveLedgerEntryDto[] = [];
  let lid = 1;
  const led = (employeeId: string, date: string, amount: number, kind: LeaveLedgerEntryDto['kind'], note: string, by: string, requestId: string | null = null) =>
    ledger.push({ id: `lg-${lid++}`, employeeId, leaveTypeId: 'lt-tahunan', date, amount, kind, note, by, requestId });
  for (const e of employees) {
    if (e.id === dewi.id) continue;
    const eligible = addDays(e.joinDate, 365) <= `${year}-12-31`;
    if (!eligible || e.employmentType === 'HARIAN' || e.employmentType === 'MAGANG') continue;
    led(e.id, `${year}-01-01`, 12, 'GRANT', `Jatah tahunan ${year}`, 'otomatis');
    const usedDays = Math.floor(r() * 9);
    if (usedDays) led(e.id, addDays(today, -Math.floor(20 + r() * 200)), -usedDays, 'USE', 'Cuti tahunan', 'atasan');
  }
  const y = `${year}`;
  led(dewi.id, `${y}-01-01`, 12, 'GRANT', `Jatah tahunan ${y}`, 'otomatis');
  led(dewi.id, `${y}-01-01`, 2, 'CARRY', `Sisa ${year - 1} dibawa (maks 6)`, 'otomatis');
  led(dewi.id, `${y}-02-10`, -1, 'USE', 'Cuti tahunan 13 Feb', 'Fitri H.');
  led(dewi.id, `${y}-03-31`, -1, 'EXPIRE', `Sisa ${year - 1} hangus`, 'otomatis');
  led(dewi.id, `${y}-05-28`, -2, 'USE', 'Cuti tahunan 2–3 Jun', 'Fitri H.');
  led(dewi.id, `${y}-06-08`, 1, 'ADJUST', 'Penyesuaian: masuk saat Idul Adha', 'Rini K. · HR');
  led(dewi.id, `${y}-10-01`, -2, 'USE', 'Cuti tahunan 9–10 Okt', 'Fitri H.');

  const fitri = tokoBks!;
  const rini = leads['dp-hr']!;
  const requests: HrRequestDto[] = [];
  const reqAt = (daysAgo: number, time = '09:00') => `${addDays(today, -daysAgo)}T${time}:00+07:00`;
  const xmasFrom = `${year}-12-24`;
  requests.push({ id: 'rq-dewi-cuti', kind: 'CUTI', employeeId: dewi.id, createdAt: reqAt(1, '19:12'), status: 'MENUNGGU', reason: 'Pulang kampung', steps: [{ role: 'ATASAN', approverId: fitri.id, decision: null, at: null, note: null }], leave: { leaveTypeId: 'lt-tahunan', from: xmasFrom, to: `${year}-12-26`, days: 2, halfDay: false, attachment: null } });
  led(dewi.id, addDays(today, -1), -2, 'PENDING', `Cuti 24–26 Des (menunggu)`, 'Dewi', 'rq-dewi-cuti');
  const yoga = byName('Yoga Pratama');
  requests.push({ id: 'rq-yoga-lembur', kind: 'LEMBUR', employeeId: yoga.id, createdAt: reqAt(2), status: 'MENUNGGU', reason: 'Bantu stok opname', steps: [{ role: 'ATASAN', approverId: fitri.id, decision: null, at: null, note: null }], overtime: { date: addDays(monday, 5), start: '15:00', end: '18:00', minutes: 180 } });
  const hendra = byName('Hendra Wijaya');
  requests.push({ id: 'rq-hendra-koreksi', kind: 'KOREKSI', employeeId: hendra.id, createdAt: reqAt(3), status: 'MENUNGGU', reason: null, steps: [{ role: 'ATASAN', approverId: fitri.id, decision: null, at: null, note: null }], correction: { date: addDays(today, -4), kind: 'OUT', time: '22:05', why: 'Lupa' } });
  const rina = byName('Rina Anggraini');
  requests.push({ id: 'rq-dewi-tukar', kind: 'TUKAR', employeeId: dewi.id, createdAt: reqAt(2), status: 'MENUNGGU', reason: 'Keperluan keluarga', steps: [{ role: 'REKAN', approverId: rina.id, decision: 'SETUJU', at: reqAt(1, '08:00'), note: null }, { role: 'ATASAN', approverId: fitri.id, decision: null, at: null, note: null }], swap: { date: addDays(monday, 2), withEmployeeId: rina.id, myShiftId: 'sh-s', theirShiftId: 'sh-p' } });
  const budi = byName('Budi Hartono');
  const ckrLead = leads['dp-dist']!;
  requests.push({ id: 'rq-budi-cuti', kind: 'CUTI', employeeId: budi.id, createdAt: reqAt(2), status: 'MENUNGGU', reason: 'Acara keluarga', steps: [{ role: 'ATASAN', approverId: ckrLead.id, decision: null, at: null, note: null }], leave: { leaveTypeId: 'lt-tahunan', from: `${year}-12-22`, to: `${year}-12-23`, days: 2, halfDay: false, attachment: null } });
  requests.push({ id: 'rq-lina-cuti', kind: 'CUTI', employeeId: lina.id, createdAt: reqAt(1), status: 'MENUNGGU', reason: 'Liburan akhir tahun', steps: [{ role: 'ATASAN', approverId: leads['dp-fin']!.id, decision: 'SETUJU', at: reqAt(0, '08:10'), note: null }, { role: 'HR', approverId: rini.id, decision: null, at: null, note: null }], leave: { leaveTypeId: 'lt-tahunan', from: `${year}-12-28`, to: `${year}-12-31`, days: 4, halfDay: false, attachment: null } });
  requests.push({ id: 'rq-yoga-sakit', kind: 'CUTI', employeeId: yoga.id, createdAt: reqAt(1), status: 'MENUNGGU', reason: 'Demam', steps: [{ role: 'ATASAN', approverId: fitri.id, decision: 'SETUJU', at: reqAt(1, '10:00'), note: null }, { role: 'HR', approverId: rini.id, decision: null, at: null, note: null }], leave: { leaveTypeId: 'lt-sakit', from: addDays(today, -1), to: addDays(today, -1), days: 1, halfDay: false, attachment: 'surat-dokter.jpg' } });
  const fajar = byName('Fajar Nugroho');
  requests.push({ id: 'rq-fajar-duka', kind: 'CUTI', employeeId: fajar.id, createdAt: reqAt(0, '06:40'), status: 'MENUNGGU', reason: 'Kakek meninggal', steps: [{ role: 'HR', approverId: rini.id, decision: null, at: null, note: null }], leave: { leaveTypeId: 'lt-duka', from: addDays(today, 3), to: addDays(today, 3), days: 1, halfDay: false, attachment: null } });
  // Approved history (feeds the leave calendar)
  const approvedLeaves: [string, string, string, string][] = [
    ['Siti Lestari', 'lt-tahunan', `${year}-12-21`, `${year}-12-23`],
    ['Hendra Wijaya', 'lt-sakit', addDays(today, -3), addDays(today, -1)],
    ['Rina Anggraini', 'lt-nikah', `${year}-12-14`, `${year}-12-16`],
    ['Nur Aini', 'lt-tahunan', `${year}-12-26`, `${year}-12-27`],
    ['Agus Prasetyo', 'lt-tahunan', `${year}-12-28`, `${year}-12-31`],
    ['Siti Lestari', 'lt-tahunan', addDays(today, 0), addDays(today, 2)],
  ];
  approvedLeaves.forEach(([n, lt, f, t], i) => {
    const e = byName(n);
    requests.push({ id: `rq-ok-${i}`, kind: 'CUTI', employeeId: e.id, createdAt: reqAt(10 + i), status: 'DISETUJUI', reason: null, steps: [{ role: 'ATASAN', approverId: e.supervisorId, decision: 'SETUJU', at: reqAt(9 + i), note: null }], leave: { leaveTypeId: lt, from: f, to: t, days: 3, halfDay: false, attachment: null } });
  });

  // Some approved leave in the past two months, so the recap and calendar are not empty.
  const plain = employees.filter((e) => !NAMED.some((n) => n.name === e.name) && e.employmentType !== 'MAGANG');
  for (let i = 0; i < 18; i++) {
    const e = plain[Math.floor(r() * plain.length)]!;
    const start = addDays(today, -Math.floor(4 + r() * 56));
    const len = 1 + Math.floor(r() * 3);
    const sick = r() < 0.3;
    requests.push({ id: `rq-past-${i}`, kind: 'CUTI', employeeId: e.id, createdAt: reqAt(Math.max(0, Math.round((Date.parse(today) - Date.parse(start)) / 86_400_000) + 3)), status: 'DISETUJUI', reason: sick ? 'Demam' : null, steps: [{ role: 'ATASAN', approverId: e.supervisorId, decision: 'SETUJU', at: null, note: null }], leave: { leaveTypeId: sick ? 'lt-sakit' : 'lt-tahunan', from: start, to: addDays(start, len - 1), days: len, halfDay: false, attachment: sick ? 'surat-dokter.jpg' : null } });
  }

  // Attendance events (past days + today until "now") --------------------------------------
  const events: AttendanceEventDto[] = [];
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const onLeave = (empId: string, date: string) => requests.some((q) => q.employeeId === empId && q.status === 'DISETUJUI' && q.leave && q.leave.from <= date && q.leave.to >= date);
  let eid = 1;
  const stamp = (date: string, minute: number) => {
    const d = addDays(date, Math.floor(minute / 1440));
    const m = ((minute % 1440) + 1440) % 1440;
    return `${d}T${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00+07:00`;
  };
  const sched = new Map(schedule.map((s) => [`${s.employeeId}|${s.date}`, s.shiftId]));
  for (const e of employees) {
    const lateProne = e.name === 'Doni Saputra' || e.name === 'Agus Prasetyo' ? 0.3 : 0.06;
    for (let d = from; d <= today; d = addDays(d, 1)) {
      const shId = sched.get(`${e.id}|${d}`);
      if (!shId || onLeave(e.id, d)) continue;
      const sh = SHIFTS.find((s) => s.id === shId)!;
      const start = hm(sh.start);
      let end = hm(sh.end);
      if (end <= start) end += 1440;
      const isToday = d === today;
      if (r() < 0.012 && !isToday) continue; // alpa
      const late = r() < lateProne;
      const inMin = start + (late ? 6 + Math.floor(r() * 35) : -Math.floor(2 + r() * 14));
      // Today: nobody has tapped in the future; Rudi has not shown up (Kehadiran mockup).
      if (isToday && (inMin > nowMin || e.name === 'Rudi Gunawan')) continue;
      const source = e.methods.includes('MESIN') && (e.methods.length === 1 || r() < 0.5) ? 'MESIN' : 'HP';
      const dev = source === 'MESIN' ? (e.branchId === 'br-bks' ? 'dv-bks' : e.branchId === 'br-cbt' ? 'dv-cbt' : 'dv-ckr') : null;
      events.push({ id: `ev-${eid++}`, employeeId: e.id, at: stamp(d, inMin), kind: 'IN', source, deviceId: dev, distanceM: source === 'HP' ? Math.floor(5 + r() * 60) : null, faceScore: source === 'HP' ? 0.9 + r() * 0.09 : null, queued: false, outsideReason: null });
      const forgot = r() < 0.002 && !isToday;
      // Mostly on time; now and then someone stays 1–3 h longer (overtime the recap counts).
      const outMin = end + (r() < 0.05 ? 60 + Math.floor(r() * 120) : Math.floor(r() * 12));
      if (!forgot && (!isToday || outMin <= nowMin)) events.push({ id: `ev-${eid++}`, employeeId: e.id, at: stamp(d, outMin), kind: 'OUT', source, deviceId: dev, distanceM: source === 'HP' ? Math.floor(5 + r() * 60) : null, faceScore: source === 'HP' ? 0.9 + r() * 0.09 : null, queued: false, outsideReason: null });
    }
  }
  // Today's notable taps (Kehadiran mockup)
  const mark = (name: string, patch: Partial<AttendanceEventDto>) => {
    const e = byName(name);
    const ev = events.find((x) => x.employeeId === e.id && x.kind === 'IN' && x.at.startsWith(today));
    if (ev) Object.assign(ev, patch);
  };
  mark('Lina Marlina', { faceScore: 0.61, source: 'HP' });
  mark('Budi Hartono', { source: 'HP', distanceM: 4200, outsideReason: 'Tugas kirim' });
  // Dewi forgot to clock out a few days ago (Riwayat absen mockup: "Lupa absen pulang" → koreksi).
  for (let back = 3; back <= 9; back++) {
    const d = addDays(today, -back);
    const outEv = events.find((x) => x.employeeId === dewi.id && x.kind === 'OUT' && x.at.startsWith(d));
    if (outEv && events.some((x) => x.employeeId === dewi.id && x.kind === 'IN' && x.at.startsWith(d))) {
      events.splice(events.indexOf(outEv), 1);
      break;
    }
  }

  // Devices, pins, custom fields, access log ---------------------------------------------
  const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const devices: DeviceDto[] = [
    { id: 'dv-ckr', code: 'GD-CKR-01', model: 'Solution X100-C', branchId: 'br-ckr', method: 'API', status: 'ONLINE', lastSeenAt: ago(2), tokenHint: '8f2a' },
    { id: 'dv-bks', code: 'TK-BKS-01', model: 'ZKTeco K40', branchId: 'br-bks', method: 'FILE', status: 'FILE', lastSeenAt: ago(60 * 15), tokenHint: null },
    { id: 'dv-cbt', code: 'TK-CBT-01', model: 'Fingerspot Revo', branchId: 'br-cbt', method: 'API', status: 'OFFLINE', lastSeenAt: ago(150), tokenHint: 'c71e' },
  ];
  const pins: MachinePinDto[] = [
    { pin: '0157', deviceId: 'dv-cbt', employeeId: null, nameOnDevice: 'FAJAR N', records: 22, suggestionId: fajar.id, suggestionWhy: 'nama di mesin "FAJAR N" mirip' },
    { pin: '0161', deviceId: 'dv-cbt', employeeId: null, nameOnDevice: 'MAGANG2', records: 11, suggestionId: null, suggestionWhy: 'tanya kepala toko' },
    { pin: '0162', deviceId: 'dv-cbt', employeeId: null, nameOnDevice: 'SARI', records: 8, suggestionId: byName('Sari Wulandari').id, suggestionWhy: 'jam absen cocok dengan jadwal Sari' },
    { pin: byName('Rudi Gunawan').machinePin ?? '0131', deviceId: 'dv-ckr', employeeId: byName('Rudi Gunawan').id, nameOnDevice: 'RUDI G', records: 64, suggestionId: null, suggestionWhy: null },
  ];
  const kasir = positions.filter((p) => p.name === 'Kasir' || p.name === 'Pramuniaga').map((p) => p.id);
  const supir = positions.filter((p) => p.name === 'Sopir').map((p) => p.id);
  const cf = (o: Partial<CustomFieldDto> & Pick<CustomFieldDto, 'id' | 'key' | 'label' | 'type'>): CustomFieldDto => ({ description: '', options: [], section: 'DIRI', required: false, sensitive: false, selfService: false, positionIds: [], remindDays: null, archived: false, ...o });
  const customFields: CustomFieldDto[] = [
    cf({ id: 'cf-1', key: 'seragam', label: 'Ukuran seragam', type: 'CHOICE', options: ['S', 'M', 'L', 'XL', 'XXL'], required: true, selfService: true }),
    cf({ id: 'cf-2', key: 'golongan_darah', label: 'Golongan darah', type: 'CHOICE', options: ['A', 'B', 'AB', 'O', 'tidak tahu'], selfService: true }),
    cf({ id: 'cf-3', key: 'ewallet', label: 'Akun e-wallet', description: 'untuk penggantian biaya', type: 'TEXT', sensitive: true }),
    cf({ id: 'cf-4', key: 'kartu_sehat', label: 'Kartu sehat penjamah pangan', description: 'foto kartu + tanggal berlaku', type: 'DOC', section: 'PEKERJAAN', required: true, positionIds: kasir, remindDays: 30 }),
    cf({ id: 'cf-5', key: 'sim_b1', label: 'SIM B1 Umum', description: 'foto SIM + tanggal berlaku', type: 'DOC', section: 'PEKERJAAN', required: true, positionIds: supir, remindDays: 60 }),
    cf({ id: 'cf-6', key: 'pernah_grup', label: 'Pernah kerja di grup', description: 'anak usaha atau toko mitra', type: 'BOOL', section: 'PEKERJAAN' }),
    cf({ id: 'cf-7', key: 'loker', label: 'Nomor loker', description: 'diganti fitur Aset (nanti)', type: 'NUMBER', archived: true }),
  ];
  const at = (daysAgo: number, time: string) => `${addDays(today, -daysAgo)}T${time}:00+07:00`;
  const accessLog: AccessLogDto[] = [
    { id: 'al-1', at: at(0, '09:12'), actorName: 'Rini Kartika', actorRole: 'MANAJER_HRD', kind: 'NIK', subject: 'Andini Putri', reason: 'pendaftaran karyawan baru', from: 'Laptop kantor · Jakarta', unusual: null },
    { id: 'al-2', at: at(0, '08:47'), actorName: 'Rini Kartika', actorRole: 'MANAJER_HRD', kind: 'KESEHATAN', subject: 'Hendra Wijaya', reason: 'surat sakit', from: 'Laptop kantor · Jakarta', unusual: null },
    { id: 'al-3', at: at(1, '16:30'), actorName: 'Admin', actorRole: 'ADMIN', kind: 'EKSPOR', subject: '128 karyawan', reason: 'laporan BPJS Ketenagakerjaan', from: 'Laptop kantor · Jakarta', unusual: null },
    { id: 'al-4', at: at(2, '22:41'), actorName: 'Rudi Santoso', actorRole: 'KEUANGAN', kind: 'REKENING', subject: '23 karyawan', reason: 'cek rekening untuk transfer THR', from: 'HP baru · Bandung', unusual: '23 nomor rekening dalam 4 menit, di luar jam kerja, dari perangkat baru' },
    { id: 'al-5', at: at(4, '14:05'), actorName: 'Rudi Santoso', actorRole: 'KEUANGAN', kind: 'REKENING', subject: 'Doni Saputra', reason: 'gaji tidak masuk — cek nomor', from: 'Laptop kantor · Jakarta', unusual: null },
    { id: 'al-6', at: at(4, '11:20'), actorName: 'Rini Kartika', actorRole: 'MANAJER_HRD', kind: 'KOLOM', subject: 'Lina Marlina', reason: 'akun e-wallet untuk penggantian', from: 'Laptop kantor · Jakarta', unusual: null },
    { id: 'al-7', at: at(5, '10:02'), actorName: 'Rini Kartika', actorRole: 'MANAJER_HRD', kind: 'NIK', subject: 'Fajar Nugroho', reason: 'verifikasi BPJS Kesehatan', from: 'Laptop kantor · Jakarta', unusual: null },
    { id: 'al-8', at: at(6, '09:31'), actorName: 'Rudi Santoso', actorRole: 'KEUANGAN', kind: 'REKENING', subject: 'Siti Lestari', reason: null, from: 'Laptop kantor · Jakarta', unusual: null },
  ];

  return { today, branches: BRANCHES, departments, positions, shifts: SHIFTS, holidays: allHolidays, employees, schedule, events, leaveTypes: LEAVE_TYPES, ledger, requests, devices, pins, customFields, accessLog };
}
