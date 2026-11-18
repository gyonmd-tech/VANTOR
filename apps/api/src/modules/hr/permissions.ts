import { P } from '@vantor/contracts';
import type { PermissionDef } from '../../platform/permissions/permission-registry.js';

export const HR_PERMISSIONS: PermissionDef[] = [
  { key: P.hr.view, description: 'HRD: melihat karyawan, organisasi, jadwal, dan kehadiran' },
  { key: P.hr.manage, description: 'HRD: menambah dan mengubah data karyawan & organisasi' },
  { key: P.hr.sensitive, description: 'HRD: membuka data sensitif (NIK, rekening, alamat) sesuai peran, tercatat' },
  { key: P.hr.schedule, description: 'HRD: mengatur shift dan jadwal' },
  { key: P.hr.attendance, description: 'HRD: melihat papan kehadiran dan rekap' },
  { key: P.hr.decide, description: 'HRD: menyetujui atau menolak cuti, lembur, koreksi di tahap HR' },
  { key: P.hr.settings, description: 'HRD: mengubah pengaturan HRD' },
  { key: P.hr.audit, description: 'HRD: melihat log akses data sensitif' },
  { key: P.attendance.self, description: 'Absensi: absen, jadwal, dan pengajuan sendiri' },
  { key: P.attendance.team, description: 'Absensi: melihat tim dalam cakupan dan menyetujui tahap atasan' },
];
