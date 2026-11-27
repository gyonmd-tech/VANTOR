import { P } from '@vantor/contracts';
import type { PermissionDef } from '../../../platform/permissions/permission-registry.js';

export const PAYROLL_PERMISSIONS: PermissionDef[] = [
  { key: P.payroll.view, description: 'Penggajian: melihat siklus gaji dan status (tanpa nominal per orang)' },
  { key: P.payroll.prepare, description: 'Penggajian: menyiapkan, menghitung ulang, dan mengajukan siklus gaji' },
  { key: P.payroll.amounts, description: 'Penggajian: melihat nominal gaji per orang dan slip' },
  { key: P.payroll.pay, description: 'Penggajian: membuat tahap pembayaran, file bank, dan menandai dibayar' },
  { key: P.payroll.settings, description: 'Penggajian: mengatur struktur gaji, profil gaji karyawan, tarif, dan aturan' },
];
