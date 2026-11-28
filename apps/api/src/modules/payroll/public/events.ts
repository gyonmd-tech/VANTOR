/** Outbox events published by Penggajian (ADR-041 §6). Accounting turns them into journals. */
export const PayrollEvents = {
  RunApproved: 'payroll.RunApproved',
  PaymentPaid: 'payroll.PaymentPaid',
} as const;

/** Journal amounts of one branch × department (aggregated over its people; money strings). */
export type PayrollBranchAmounts = {
  branchId: string;
  /** Department of these people (expense lines carry it as memo, TD-72); absent in events before v0.12.1. */
  departmentName?: string;
  salary: string;
  overtime: string;
  taxAllowance: string;
  bpjsEmployer: string;
  /** PPh 21 withheld (negative = refund paid out). */
  pph21: string;
  /** Employee + employer BPJS owed to BPJS. */
  bpjsPayable: string;
  /** Loan instalments taken back. */
  receivable: string;
  net: string;
};

export type PayrollRunApprovedPayload = { runId: string; runNo: string; date: string; byBranch: PayrollBranchAmounts[] };
export type PayrollPaymentPaidPayload = { runId: string; runNo: string; paymentId: string; stage: number; date: string; cashAccountId: string; byBranch: { branchId: string; amount: string }[] };
