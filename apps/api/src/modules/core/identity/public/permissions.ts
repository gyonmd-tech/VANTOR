import { P } from '@vantor/contracts';
import type { PermissionDef } from '../../../../platform/permissions/permission-registry.js';

export const IDENTITY_PERMISSIONS: PermissionDef[] = [
  { key: P.audit.view, description: 'Melihat audit log' },
];
