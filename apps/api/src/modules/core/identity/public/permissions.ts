import type { PermissionDef } from '../../../../platform/permissions/permission-registry.js';

export const IDENTITY_PERMISSIONS: PermissionDef[] = [
  { key: 'core.user.view', description: 'Melihat daftar user' },
  { key: 'core.user.manage', description: 'Membuat/mengubah user, role, dan akses cabang' },
  { key: 'core.audit.view', description: 'Melihat audit log' },
];
