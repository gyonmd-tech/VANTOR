/** Events published by the purchasing module (spec m3 C11): basis of the AP & stock journals in M4. */
export const PurchasingEvents = {
  GoodsReceived: 'purchasing.GoodsReceived',
  PurchaseReturned: 'purchasing.PurchaseReturned',
  SupplierInvoiceReady: 'purchasing.SupplierInvoiceReady',
} as const;

export type PurchasingEventPayload = {
  documentId: string;
  docNo: string;
  supplierId: string;
  warehouseId?: string;
  /** Value excl. VAT (stock value for GR/returns, DPP for invoices). */
  value: string;
  vatAmount?: string;
  total?: string;
  dueDate?: string;
};
