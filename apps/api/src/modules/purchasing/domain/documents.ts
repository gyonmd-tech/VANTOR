import { DomainError, Quantity } from '@vantor/domain-kit';
import type { InvoiceStatus, OrderStatus, PurchaseReturnStatus, RequestStatus } from '@vantor/contracts';

/** Pure status machines of purchasing documents (spec m3 C2–C9). */

export type RequestAction = 'edit' | 'submit' | 'cancel' | 'order';
const REQUEST_FROM: Record<RequestAction, RequestStatus[]> = {
  edit: ['DRAFT'],
  submit: ['DRAFT'],
  cancel: ['DRAFT', 'SUBMITTED'],
  order: ['SUBMITTED', 'PARTIAL'],
};
export function assertRequestAction(status: RequestStatus, action: RequestAction): void {
  if (!REQUEST_FROM[action].includes(status)) {
    throw new DomainError('PUR_REQUEST_INVALID_STATE', `Permintaan berstatus ${status} tidak bisa di-${action}`, { status, action });
  }
}

/** PR status from how much of each line went into POs. */
export function requestStatus(lines: { qty: string; qtyOrdered: string }[]): Extract<RequestStatus, 'SUBMITTED' | 'PARTIAL' | 'DONE'> {
  const done = lines.filter((l) => !Quantity.of(l.qtyOrdered).lessThan(l.qty)).length;
  const any = lines.some((l) => Quantity.of(l.qtyOrdered).isPositive());
  if (done === lines.length) return 'DONE';
  return any ? 'PARTIAL' : 'SUBMITTED';
}

export type OrderAction = 'edit' | 'submit' | 'approved' | 'rejected' | 'receive' | 'close' | 'cancel';
const ORDER_FROM: Record<OrderAction, OrderStatus[]> = {
  edit: ['DRAFT'],
  submit: ['DRAFT'],
  approved: ['PENDING_APPROVAL'],
  rejected: ['PENDING_APPROVAL'],
  receive: ['APPROVED', 'PARTIAL'],
  close: ['APPROVED', 'PARTIAL'],
  cancel: ['DRAFT'],
};
export function assertOrderAction(status: OrderStatus, action: OrderAction): void {
  if (!ORDER_FROM[action].includes(status)) {
    throw new DomainError('PUR_ORDER_INVALID_STATE', `PO berstatus ${status} tidak bisa di-${action}`, { status, action });
  }
}

/** After a receipt: fully received when every line reached its ordered qty (bonus not required). */
export function orderStatusAfterReceipt(lines: { qty: string; qtyReceived: string }[]): Extract<OrderStatus, 'PARTIAL' | 'RECEIVED'> {
  return lines.every((l) => !Quantity.of(l.qtyReceived).lessThan(l.qty)) ? 'RECEIVED' : 'PARTIAL';
}

export function assertReturnPending(status: PurchaseReturnStatus): void {
  if (status !== 'PENDING_APPROVAL') throw new DomainError('PUR_RETURN_INVALID_STATE', `Retur berstatus ${status} sudah diproses`);
}

export function assertInvoicePending(status: InvoiceStatus): void {
  if (status !== 'PENDING_APPROVAL') throw new DomainError('PUR_INVOICE_INVALID_STATE', `Tagihan berstatus ${status} sudah diproses`);
}
