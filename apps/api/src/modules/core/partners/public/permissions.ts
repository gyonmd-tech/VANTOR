import { P } from '@vantor/contracts';
import type { PermissionDef } from '../../../../platform/permissions/permission-registry.js';

export const PARTNER_PERMISSIONS: PermissionDef[] = [
  { key: P.partner.view, description: 'Melihat pelanggan, supplier, dan alamat' },
  { key: P.partner.manage, description: 'Mengelola pelanggan, supplier, dan alamat' },
];
