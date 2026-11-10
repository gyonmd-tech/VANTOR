import { P } from '@vantor/contracts';
import type { PermissionDef } from '../../../platform/permissions/permission-registry.js';

export const PURCHASING_PERMISSIONS: PermissionDef[] = [
  { key: P.purchaseRequest.create, description: 'Membuat permintaan pembelian (PR) untuk gudangnya' },
  { key: P.purchaseOrder.view, description: 'Melihat permintaan, PO, penerimaan, retur, dan tagihan supplier' },
  { key: P.purchaseOrder.manage, description: 'Membuat & mengajukan PO, menutup PO' },
  { key: P.goodsReceipt.create, description: 'Menerima barang dari PO (GR)' },
  { key: P.purchaseReturn.manage, description: 'Membuat retur pembelian' },
  { key: P.supplierInvoice.manage, description: 'Mencatat & mencocokkan tagihan supplier' },
];
