import { Injectable } from '@nestjs/common';
import { Money } from '@vantor/domain-kit';
import type { PrismaService, Tx } from '../../../platform/prisma/prisma.service.js';

type Db = Tx | PrismaService;

/** What other modules may ask the sales module (Accounting: AR reconciliation at close). */
@Injectable()
export class SalesFacade {
  /** AR sub-ledger outstanding as of a date: Σ AR items dated ≤ asOf − Σ receipts dated ≤ asOf. */
  async arOutstanding(db: Db, companyId: string, asOf: string): Promise<string> {
    const d = new Date(`${asOf}T00:00:00Z`);
    const rows = await db.$queryRaw<{ v: string | null }[]>`
      SELECT (COALESCE((SELECT SUM(amount) FROM sales.ar_items WHERE company_id = ${companyId}::uuid AND doc_date <= ${d}), 0)
            - COALESCE((SELECT SUM(a.amount) FROM sales.receipt_allocations a JOIN sales.customer_receipts r ON r.id = a.receipt_id
                        WHERE r.company_id = ${companyId}::uuid AND r.receipt_date <= ${d}), 0))::text AS v`;
    return Money.of(rows[0]?.v ?? '0').toString();
  }
}
