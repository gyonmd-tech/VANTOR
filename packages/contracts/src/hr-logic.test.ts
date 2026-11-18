import { describe, expect, it } from 'vitest';
import { activeDependents, missingRequirements, type ModuleId } from './modules';
import { workspacesFor } from './workspaces';
import { P } from './permissions';
import {
  addDays,
  annualEntitlement,
  approvalSteps,
  carryOver,
  computeAttendanceDay,
  distanceMeters,
  fmtHm,
  hm,
  leaveBalance,
  leaveDays,
  maskNik,
  maskPhone,
  maskTail,
  sensitiveAccess,
  weekday,
  hrRoleFromCodes,
} from './hr-logic';

const PAGI = { start: '07:00', end: '15:00', breakMinutes: 60 };
const MALAM = { start: '22:00', end: '06:00', breakMinutes: 60 };

describe('computeAttendanceDay', () => {
  it('tepat waktu & pulang sesuai jadwal → HADIR, istirahat dipotong', () => {
    const r = computeAttendanceDay({ shift: PAGI, events: [{ kind: 'IN', minute: hm('06:52') }, { kind: 'OUT', minute: hm('15:02') }], leave: null, holiday: false });
    expect(r.status).toBe('HADIR');
    expect(r.workedMinutes).toBe(8 * 60 + 2 - 60);
    expect(r.overtimeMinutes).toBe(2);
  });
  it('telat di atas toleransi → TERLAMBAT; di dalam toleransi tidak', () => {
    const late = computeAttendanceDay({ shift: PAGI, events: [{ kind: 'IN', minute: hm('07:36') }, { kind: 'OUT', minute: hm('15:00') }], leave: null, holiday: false, graceMinutes: 5 });
    expect(late.status).toBe('TERLAMBAT');
    expect(late.lateMinutes).toBe(36);
    const ok = computeAttendanceDay({ shift: PAGI, events: [{ kind: 'IN', minute: hm('07:04') }, { kind: 'OUT', minute: hm('15:00') }], leave: null, holiday: false, graceMinutes: 5 });
    expect(ok.status).toBe('HADIR');
  });
  it('pulang cepat', () => {
    expect(computeAttendanceDay({ shift: PAGI, events: [{ kind: 'IN', minute: hm('07:00') }, { kind: 'OUT', minute: hm('13:00') }], leave: null, holiday: false }).status).toBe('PULANG_CEPAT');
  });
  it('hari ini: belum mulai, belum absen, sedang bekerja', () => {
    expect(computeAttendanceDay({ shift: PAGI, events: [], leave: null, holiday: false, now: hm('06:30') }).status).toBe('BELUM_MULAI');
    expect(computeAttendanceDay({ shift: PAGI, events: [], leave: null, holiday: false, now: hm('08:42') }).status).toBe('BELUM_ABSEN');
    expect(computeAttendanceDay({ shift: PAGI, events: [{ kind: 'IN', minute: hm('06:52') }], leave: null, holiday: false, now: hm('08:42') }).status).toBe('BERLANGSUNG');
  });
  it('hari yang sudah lewat: alpa dan lupa absen pulang', () => {
    expect(computeAttendanceDay({ shift: PAGI, events: [], leave: null, holiday: false }).status).toBe('ALPA');
    expect(computeAttendanceDay({ shift: PAGI, events: [{ kind: 'IN', minute: hm('06:55') }], leave: null, holiday: false }).status).toBe('LUPA_PULANG');
  });
  it('shift malam lintas tengah malam', () => {
    const r = computeAttendanceDay({ shift: MALAM, events: [{ kind: 'IN', minute: hm('21:55') }, { kind: 'OUT', minute: 1440 + hm('06:03') }], leave: null, holiday: false });
    expect(r.status).toBe('HADIR');
    expect(r.workedMinutes).toBe(8 * 60 + 3 - 60);
  });
  it('cuti mengalahkan jadwal; libur dengan absen = lembur', () => {
    expect(computeAttendanceDay({ shift: PAGI, events: [], leave: 'CUTI', holiday: false }).status).toBe('CUTI');
    const off = computeAttendanceDay({ shift: null, events: [{ kind: 'IN', minute: hm('15:00') }, { kind: 'OUT', minute: hm('18:00') }], leave: null, holiday: false });
    expect(off.status).toBe('LIBUR');
    expect(off.overtimeMinutes).toBe(180);
  });
});

describe('saldo cuti', () => {
  it('buku besar Dewi: 9 sekarang, 7 kalau yang menunggu disetujui', () => {
    const e = [
      { date: '2026-01-01', amount: 12, kind: 'GRANT' as const },
      { date: '2026-01-01', amount: 2, kind: 'CARRY' as const },
      { date: '2026-02-10', amount: -1, kind: 'USE' as const },
      { date: '2026-03-31', amount: -1, kind: 'EXPIRE' as const },
      { date: '2026-05-28', amount: -2, kind: 'USE' as const },
      { date: '2026-06-08', amount: 1, kind: 'ADJUST' as const },
      { date: '2026-10-01', amount: -2, kind: 'USE' as const },
      { date: '2026-11-16', amount: -2, kind: 'PENDING' as const },
    ];
    expect(leaveBalance(e, '2026-11-17')).toEqual({ balance: 9, pending: -2, afterPending: 7 });
    expect(leaveBalance(e, '2026-03-01').balance).toBe(13);
  });
  it('jatah tahunan: belum berhak, prorata, penuh', () => {
    const lina = { joinDate: '2026-02-12', quotaDays: 12, eligibleAfterMonths: 12, prorata: true };
    expect(annualEntitlement({ ...lina, year: 2026 }).days).toBe(0);
    expect(annualEntitlement({ ...lina, year: 2027 })).toEqual({ eligibleFrom: '2027-02-12', days: 10 });
    expect(annualEntitlement({ ...lina, year: 2027, prorata: false }).days).toBe(12);
    expect(annualEntitlement({ ...lina, year: 2028 }).days).toBe(12);
  });
  it('sisa dibawa dibatasi', () => {
    expect(carryOver(9, 6)).toEqual({ carried: 6, lapsed: 3 });
    expect(carryOver(2, 6)).toEqual({ carried: 2, lapsed: 0 });
  });
  it('hari kerja cuti melewati libur Natal & Minggu', () => {
    const red = new Set(['2026-12-25']);
    const work = (d: string) => !red.has(d) && weekday(d) !== 6;
    expect(leaveDays('2026-12-24', '2026-12-26', work)).toEqual({ calendarDays: 3, workDays: 2 });
    expect(leaveDays('2026-12-24', '2026-12-24', work, true).workDays).toBe(0.5);
  });
});

describe('tanggal, jam, lokasi, penyamaran', () => {
  it('jam & tanggal', () => {
    expect(fmtHm(hm('06:52'))).toBe('06.52');
    expect(fmtHm(1440 + 63)).toBe('01.03');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(weekday('2026-11-17')).toBe(1);
  });
  it('jarak ± 340 m', () => {
    const toko = { lat: -6.2383, lng: 106.9756 };
    const d = distanceMeters(toko, { lat: -6.2383 + 0.00306, lng: 106.9756 });
    expect(d).toBeGreaterThan(330);
    expect(d).toBeLessThan(350);
  });
  it('penyamaran & hak lihat', () => {
    expect(maskNik('3174012345670012')).toBe('3174 •••• •••• 0012');
    expect(maskTail('1234564471')).toBe('•••• 4471');
    expect(maskPhone('0812-3456-4471')).toBe('0812 •••• 4471');
    expect(sensitiveAccess('MANAJER_HRD', 'REKENING')).toBe('OPEN');
    expect(sensitiveAccess('STAF_HRD', 'REKENING')).toBe('MASKED');
    expect(sensitiveAccess('KEUANGAN', 'REKENING')).toBe('REASON');
    expect(sensitiveAccess('ATASAN', 'NIK')).toBe('MASKED');
  });
});

describe('alur persetujuan & modul', () => {
  it('langkah persetujuan', () => {
    expect(approvalSteps('CUTI', { days: 2 })).toEqual(['ATASAN']);
    expect(approvalSteps('CUTI', { days: 4 })).toEqual(['ATASAN', 'HR']);
    expect(approvalSteps('TUKAR', {})).toEqual(['REKAN', 'ATASAN']);
    expect(approvalSteps('DATA', {})).toEqual(['HR']);
  });
  it('Absensi butuh HRD', () => {
    const on = new Set<ModuleId>(['hrd', 'absensi']);
    expect(activeDependents('hrd', (m) => on.has(m))).toEqual(['absensi']);
    expect(missingRequirements('absensi', (m) => m !== 'hrd')).toEqual(['hrd']);
  });
  it('ruang kerja HRD & Absensi terbuka dari izinnya', () => {
    expect(workspacesFor([P.hr.view]).map((w) => w.id)).toEqual(['hrd']);
    expect(workspacesFor([P.attendance.self]).map((w) => w.id)).toEqual(['absensi']);
  });
});

describe('peran HR dari kode peran (ADR-040)', () => {
  it('yang terkuat menang', () => {
    expect(hrRoleFromCodes(['ADMIN', 'MANAJER_HRD'])).toBe('MANAJER_HRD');
    expect(hrRoleFromCodes(['ATASAN', 'STAF_HRD'])).toBe('STAF_HRD');
    expect(hrRoleFromCodes(['ACCOUNTANT'])).toBe('KEUANGAN');
    expect(hrRoleFromCodes(['ADMIN', 'ATASAN'])).toBe('ADMIN');
    expect(hrRoleFromCodes(['ATASAN', 'CASHIER'])).toBe('ATASAN');
    expect(hrRoleFromCodes(['CASHIER'])).toBe('KARYAWAN');
  });
});
