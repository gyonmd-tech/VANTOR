import { P } from '@vantor/contracts';
import type { PermissionDef } from '../../../../platform/permissions/permission-registry.js';

export const ORGANIZATION_PERMISSIONS: PermissionDef[] = [
  { key: P.branch.view, description: 'Melihat cabang, gudang, dan lokasi rak' },
  { key: P.branch.manage, description: 'Mengelola cabang, gudang, dan lokasi rak' },
  { key: P.vehicle.manage, description: 'Mengelola armada pengiriman' },
  { key: P.employee.manage, description: 'Mengelola kru (sopir & kenek)' },
];
