import { P } from '@vantor/contracts';
import type { PermissionDef } from '../../../../platform/permissions/permission-registry.js';

export const DATAHUB_PERMISSIONS: PermissionDef[] = [
  { key: P.datahub.import, description: 'Mengimpor data dari Excel/CSV (pratinjau & simpan)' },
  { key: P.datahub.export, description: 'Mengekspor data ke Excel/CSV' },
];
