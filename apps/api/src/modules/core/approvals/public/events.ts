/**
 * Events published by the approval engine (ADR-010). A module that owns a document type registers an
 * OutboxHandler for these and updates its document when `payload.docType` is its own.
 */
export const ApprovalEvents = {
  Requested: 'core.ApprovalRequested',
  Approved: 'core.ApprovalApproved',
  Rejected: 'core.ApprovalRejected',
  /** A pending request was withdrawn (by its requester in the inbox or by the owning module). */
  Cancelled: 'core.ApprovalCancelled',
} as const;

export type ApprovalEventPayload = {
  requestId: string;
  docType: string;
  docId: string;
  docNo: string;
  decidedBy?: string;
  note?: string | null;
};
