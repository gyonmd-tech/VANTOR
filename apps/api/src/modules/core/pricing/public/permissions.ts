import { P } from '@vantor/contracts';
import type { PermissionDef } from '../../../../platform/permissions/permission-registry.js';

export const PRICING_PERMISSIONS: PermissionDef[] = [
  { key: P.price.view, description: 'Melihat daftar harga dan riwayat harga' },
  { key: P.price.manage, description: 'Menjadwalkan dan mengubah harga' },
  { key: P.promo.manage, description: 'Mengelola promo grosir & kasir' },
];
