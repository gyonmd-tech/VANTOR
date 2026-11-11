import { P } from '@vantor/contracts';
import type { PermissionDef } from '../../../platform/permissions/permission-registry.js';

export const SALES_PERMISSIONS: PermissionDef[] = [
  { key: P.salesOrder.view, description: 'Melihat sales order, surat jalan, faktur, pelunasan, retur penjualan' },
  { key: P.salesOrder.manage, description: 'Membuat & mengajukan sales order (salesman: pelanggannya sendiri)' },
  { key: P.delivery.manage, description: 'Membuat surat jalan, berangkat, konfirmasi terima' },
  { key: P.customerReceipt.manage, description: 'Mencatat pelunasan pelanggan, setoran salesman, mencairkan giro' },
  { key: P.collect.field, description: 'Menagih pelanggan di lapangan (tunai/giro ke Kas Salesman)' },
  { key: P.salesReturn.manage, description: 'Mengajukan & menerima retur penjualan' },
  { key: P.ar.view, description: 'Melihat piutang, jatuh tempo, umur piutang, laporan penjualan' },
];
