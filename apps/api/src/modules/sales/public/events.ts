/** Events published by the sales module (spec m5 C6, C9): the money side of sales journals (ADR-017). */
export const SalesEvents = {
  InvoicePosted: 'sales.SalesInvoicePosted',
  ReturnReceived: 'sales.SalesReturnReceived',
} as const;

/** Self-contained (no lookups needed to journal it). */
export type SalesMoneyPayload = {
  documentId: string;
  docNo: string;
  customerId: string;
  customerName: string;
  branchId: string;
  date: string; // YYYY-MM-DD
  subtotal: string; // excl. VAT
  vatAmount: string;
  total: string;
};
