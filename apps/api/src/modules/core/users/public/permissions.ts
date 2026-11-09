import { P } from '@vantor/contracts';
import type { PermissionDef } from '../../../../platform/permissions/permission-registry.js';

export const USER_PERMISSIONS: PermissionDef[] = [
  { key: P.user.view, description: 'Melihat pengguna dan peran' },
  { key: P.user.manage, description: 'Membuat/mengubah pengguna, reset password, akses cabang' },
  { key: P.role.manage, description: 'Membuat/mengubah peran dan matriks izin' },
];
