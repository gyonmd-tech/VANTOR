import { P, PRODUCT_PERMISSIONS } from '@vantor/contracts';
import type { PermissionDef } from '../../../../platform/permissions/permission-registry.js';

export const PRODUCT_PERMISSION_DEFS: PermissionDef[] = [
  { key: PRODUCT_PERMISSIONS.view, description: 'Melihat produk, kategori, dan merek' },
  { key: PRODUCT_PERMISSIONS.create, description: 'Membuat produk' },
  { key: PRODUCT_PERMISSIONS.update, description: 'Mengubah produk, satuan, dan barcode' },
  { key: P.category.manage, description: 'Mengelola kategori dan merek' },
];
