import { PRODUCT_PERMISSIONS } from '@sinergi/contracts';
import type { PermissionDef } from '../../../../platform/permissions/permission-registry.js';

export const PRODUCT_PERMISSION_DEFS: PermissionDef[] = [
  { key: PRODUCT_PERMISSIONS.view, description: 'Melihat produk' },
  { key: PRODUCT_PERMISSIONS.create, description: 'Membuat produk' },
  { key: PRODUCT_PERMISSIONS.update, description: 'Mengubah produk' },
];
