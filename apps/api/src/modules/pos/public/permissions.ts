import { P } from '@vantor/contracts';
import type { PermissionDef } from '../../../platform/permissions/permission-registry.js';

export const POS_PERMISSIONS: PermissionDef[] = [
  { key: P.posSale.create, description: 'Kasir: membuat transaksi & retur dengan struk di terminal' },
  { key: P.posSession.manage, description: 'Kasir: buka/tutup hari & sesi laci, ambil uang/kas kecil (dengan PIN atasan)' },
  { key: P.posOverride.approve, description: 'Memberi PIN persetujuan kasir (diskon, bon, retur, ambil uang)' },
  { key: P.posTerminal.manage, description: 'Mengelola & mengaktifkan terminal kasir' },
  { key: P.posCash.manage, description: 'Uang toko: verifikasi selisih laci, setoran ke bank' },
  { key: P.posReport.view, description: 'Melihat laporan toko, struk, sesi, laporan Z' },
  { key: P.posSettlement.manage, description: 'Mencatat pencairan EDC/QRIS (MDR)' },
  { key: P.posProvider.manage, description: 'Mengelola penyedia pembayaran & tarif MDR' },
];
