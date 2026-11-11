import { P } from '@vantor/contracts';
import type { PermissionDef } from '../../../platform/permissions/permission-registry.js';

export const DISTRIBUTION_PERMISSIONS: PermissionDef[] = [
  { key: P.picklist.view, description: 'Melihat pick list' },
  { key: P.picklist.manage, description: 'Membuat pick list, mengambil/mengganti/menandai kurang' },
  { key: P.trip.view, description: 'Melihat trip pengiriman, biaya, dan setoran' },
  { key: P.trip.manage, description: 'Membuat trip, berangkat/pulang, konfirmasi atas nama sopir' },
  { key: P.trip.drive, description: 'Menjalankan trip sendiri di halaman sopir (/driver)' },
  { key: P.trip.settle, description: 'Menutup trip: menerima setoran sopir & selisih' },
  { key: P.distReport.view, description: 'Melihat laporan distribusi (ketepatan kirim, armada, biaya)' },
];
