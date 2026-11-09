import { P } from '@vantor/contracts';
import type { PermissionDef } from '../../../../platform/permissions/permission-registry.js';

export const APPROVAL_PERMISSIONS: PermissionDef[] = [
  { key: P.approvalRule.manage, description: 'Mengatur aturan approval dan menguji aturan' },
  { key: P.approval.decide, description: 'Menyetujui/menolak dokumen sesuai peran' },
];
