import { P } from '@vantor/contracts';
import type { PermissionDef } from '../../../platform/permissions/permission-registry.js';

export const INVENTORY_PERMISSIONS: PermissionDef[] = [
  { key: P.stock.view, description: 'Melihat stok, kartu stok, dan dokumen stok di cabangnya' },
  { key: P.stock.viewCost, description: 'Melihat harga pokok & nilai persediaan' },
  { key: P.transfer.request, description: 'Meminta transfer stok ke gudang/tokonya' },
  { key: P.transfer.manage, description: 'Membuat, menyetujui, dan mengirim transfer stok' },
  { key: P.transfer.receive, description: 'Menerima transfer stok' },
  { key: P.count.manage, description: 'Mengelola stock opname' },
  { key: P.adjustment.create, description: 'Membuat penyesuaian stok (melalui approval)' },
  { key: P.reorder.manage, description: 'Mengelola titik pesan ulang (min/max)' },
  { key: P.reorder.propose, description: 'Akun layanan forecast: mengirim usulan min/max (M8)' },
  { key: P.reorder.approve, description: 'Menyetujui/menolak usulan min/max dari forecast (M8)' },
];
