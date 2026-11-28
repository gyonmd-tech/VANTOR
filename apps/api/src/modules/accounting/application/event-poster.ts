import { Injectable } from '@nestjs/common';
import { Money, uuidv7 } from '@vantor/domain-kit';
import type { Tx } from '../../../platform/prisma/prisma.service.js';
import type { DomainEvent } from '../../../platform/outbox/domain-event.js';
import { InventoryEvents, type StockPostedPayload } from '../../inventory/public/events.js';
import { InventoryFacade } from '../../inventory/public/inventory.facade.js';
import { PurchasingEvents, type PurchasingEventPayload } from '../../purchasing/public/events.js';
import { PurchasingFacade } from '../../purchasing/public/purchasing.facade.js';
import { SalesEvents, type SalesMoneyPayload } from '../../sales/public/events.js';
import { PayrollEvents, type PayrollLoanCashPayload, type PayrollPaymentPaidPayload, type PayrollRunApprovedPayload } from '../../payroll/public/events.js';
import { debitNoteAmount, goodsReceiptJournal, jakartaDate, payrollLoanJournal, payrollPaymentJournal, payrollRunJournal, purchaseReturnJournal, salesInvoiceJournal, salesReturnJournal, stockJournal, supplierInvoiceJournal, type JournalDraft } from '../domain/posting.js';
import { LedgerService, type PostedJournal } from './ledger.service.js';
import { AccountingScope, toDate } from './support.js';

/** Event types that produce journals (ADR-017 §3). */
export const POSTED_EVENT_TYPES = [InventoryEvents.StockPosted, PurchasingEvents.GoodsReceived, PurchasingEvents.PurchaseReturned, PurchasingEvents.SupplierInvoiceReady, SalesEvents.InvoicePosted, SalesEvents.ReturnReceived, PayrollEvents.RunApproved, PayrollEvents.PaymentPaid, PayrollEvents.LoanDisbursed, PayrollEvents.LoanRepaid];

/**
 * Turns one stored event into its journal (and AP sub-ledger rows). Used by the outbox handler for
 * new events and by the replay for old ones — the same code path, idempotent per event id.
 */
@Injectable()
export class EventPoster {
  constructor(
    private readonly ledger: LedgerService,
    private readonly scope: AccountingScope,
    private readonly purchasing: PurchasingFacade,
    private readonly inventory: InventoryFacade,
  ) {}

  async post(tx: Tx, event: DomainEvent): Promise<PostedJournal | null> {
    if (!POSTED_EVENT_TYPES.includes(event.type as (typeof POSTED_EVENT_TYPES)[number])) return null;
    if (await this.ledger.alreadyPosted(tx, event.id)) return null;
    const companyId = event.companyId;
    const draft = await this.draft(tx, event);
    if (!draft) return null;
    return this.ledger.post(tx, companyId, draft, { eventId: event.id, createdBy: event.actor.userId });
  }

  private async draft(tx: Tx, event: DomainEvent): Promise<JournalDraft | null> {
    const companyId = event.companyId;
    const date = jakartaDate(event.occurredAt);
    const branches = await this.scope.warehouseBranches(tx, companyId);
    const ho = await this.scope.headOffice(tx, companyId);
    const branchOf = (wh: string | undefined | null) => (wh && branches.get(wh)) || event.branchId || ho;

    switch (event.type) {
      case InventoryEvents.StockPosted: {
        const p = event.payload as StockPostedPayload;
        return stockJournal({ movementType: p.movementType, sourceType: p.sourceType, sourceId: p.sourceId, sourceNo: p.sourceNo, date, lines: p.lines }, (wh) => branchOf(wh));
      }
      case PurchasingEvents.GoodsReceived: {
        const p = event.payload as PurchasingEventPayload;
        const sup = await this.scope.supplier(tx, companyId, p.supplierId);
        return goodsReceiptJournal({ receiptId: p.documentId, docNo: p.docNo, date, value: p.value, branchId: branchOf(p.warehouseId), supplierId: sup.id, supplierName: sup.name });
      }
      case PurchasingEvents.SupplierInvoiceReady: {
        const p = event.payload as PurchasingEventPayload;
        const inv = await this.purchasing.invoiceForPosting(tx, companyId, p.documentId);
        const sup = await this.scope.supplier(tx, companyId, inv.supplierId);
        const byBranch = new Map<string, Money>();
        for (const g of inv.grValueByWarehouse) byBranch.set(branchOf(g.warehouseId), (byBranch.get(branchOf(g.warehouseId)) ?? Money.zero()).plus(g.value));
        const grValueByBranch = [...byBranch.entries()].map(([branchId, v]) => ({ branchId, value: v.toString() }));
        const apBranchId = grValueByBranch.slice().sort((a, b) => Money.of(b.value).raw.comparedTo(Money.of(a.value).raw))[0]?.branchId ?? ho;
        await this.apItem(tx, {
          companyId,
          supplierId: sup.id,
          kind: 'INVOICE',
          sourceId: inv.invoiceId,
          docNo: inv.docNo,
          supplierInvoiceNo: inv.supplierInvoiceNo,
          docDate: inv.invoiceDate,
          dueDate: inv.dueDate,
          amount: inv.total,
          branchId: apBranchId,
        });
        return supplierInvoiceJournal({ invoiceId: inv.invoiceId, docNo: inv.docNo, supplierInvoiceNo: inv.supplierInvoiceNo, supplierId: sup.id, supplierName: sup.name, date: inv.invoiceDate, isPkp: inv.isPkp, vatAmount: inv.vatAmount, total: inv.total, grValueByBranch, apBranchId });
      }
      case PurchasingEvents.PurchaseReturned: {
        const p = event.payload as PurchasingEventPayload;
        const r = await this.purchasing.returnForPosting(tx, companyId, p.documentId);
        const sup = await this.scope.supplier(tx, companyId, r.supplierId);
        const stock = Money.zero().minus(await this.inventory.sourceValue(tx, companyId, 'PURCHASE_RETURN', r.returnId));
        const branchId = branchOf(r.warehouseId);
        const returnDate = jakartaDate(r.postedAt);
        const dn = debitNoteAmount(r);
        if (!dn.total.isZero()) {
          await this.apItem(tx, { companyId, supplierId: sup.id, kind: 'DEBIT_NOTE', sourceId: r.returnId, docNo: r.docNo, supplierInvoiceNo: null, docDate: returnDate, dueDate: returnDate, amount: Money.zero().minus(dn.total).toString(), branchId });
        }
        return purchaseReturnJournal({ returnId: r.returnId, docNo: r.docNo, supplierId: sup.id, supplierName: sup.name, date: returnDate, branchId, isPkp: r.isPkp, vatRate: r.vatRate, stockValue: stock.toString(), uninvoicedGrValue: r.uninvoicedGrValue, invoicedDpp: r.invoicedDpp });
      }
      case SalesEvents.InvoicePosted:
        return salesInvoiceJournal(event.payload as SalesMoneyPayload);
      case SalesEvents.ReturnReceived:
        return salesReturnJournal(event.payload as SalesMoneyPayload);
      case PayrollEvents.RunApproved:
        return payrollRunJournal(event.payload as PayrollRunApprovedPayload);
      case PayrollEvents.PaymentPaid: {
        const p = event.payload as PayrollPaymentPaidPayload;
        const cash = await tx.cashAccount.findFirstOrThrow({ where: { id: p.cashAccountId, companyId } });
        return payrollPaymentJournal({ ...p, cashAccountId: cash.accountId, cashBranchId: cash.branchId });
      }
      case PayrollEvents.LoanDisbursed:
      case PayrollEvents.LoanRepaid: {
        const p = event.payload as PayrollLoanCashPayload;
        const cash = await tx.cashAccount.findFirstOrThrow({ where: { id: p.cashAccountId, companyId } });
        return payrollLoanJournal({ kind: event.type === PayrollEvents.LoanDisbursed ? 'DISBURSED' : 'REPAID', ...p, cashAccountId: cash.accountId, cashBranchId: cash.branchId });
      }
      default:
        return null;
    }
  }

  /** AP sub-ledger row (spec C5), idempotent per source document. */
  private async apItem(
    tx: Tx,
    a: { companyId: string; supplierId: string; kind: 'INVOICE' | 'DEBIT_NOTE'; sourceId: string; docNo: string; supplierInvoiceNo: string | null; docDate: string; dueDate: string; amount: string; branchId: string },
  ): Promise<void> {
    const exists = await tx.apItem.findUnique({ where: { kind_sourceId: { kind: a.kind, sourceId: a.sourceId } } });
    if (exists) return;
    await tx.apItem.create({
      data: { id: uuidv7(), companyId: a.companyId, supplierId: a.supplierId, kind: a.kind, sourceId: a.sourceId, docNo: a.docNo, supplierInvoiceNo: a.supplierInvoiceNo, docDate: toDate(a.docDate), dueDate: toDate(a.dueDate), amount: a.amount, branchId: a.branchId },
    });
  }
}

