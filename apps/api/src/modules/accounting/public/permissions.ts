import { P } from '@vantor/contracts';
import type { PermissionDef } from '../../../platform/permissions/permission-registry.js';

export const ACCOUNTING_PERMISSIONS: PermissionDef[] = [
  { key: P.accReport.view, description: 'Melihat jurnal, buku besar, dan laporan keuangan' },
  { key: P.coa.manage, description: 'Mengelola daftar akun & pemetaan akun otomatis' },
  { key: P.journal.manage, description: 'Membuat jurnal manual & jurnal pembalik' },
  { key: P.ap.view, description: 'Melihat utang supplier, jatuh tempo, dan pembayaran' },
  { key: P.payment.manage, description: 'Membuat pembayaran ke supplier' },
  { key: P.cash.manage, description: 'Mengelola rekening & bukti kas/bank' },
  { key: P.period.manage, description: 'Menutup & membuka ulang periode akuntansi' },
];
