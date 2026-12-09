import { Injectable } from '@nestjs/common';
import { Money } from '@vantor/domain-kit';
import type { PrismaService, Tx } from '../../../platform/prisma/prisma.service.js';

type Db = Tx | PrismaService;

/** What other modules may ask the POS module (Accounting: close checklist, ADR-026). */
@Injectable()
export class PosFacade {
  /** Drawer sessions of business days ≤ asOf still open (their summary journal is not posted yet). */
  /** M11 v0.12.3 (Q8): store sales excl. VAT per cashier (user id) in [from, to], less their returns in the period. */
  async revenueByCashier(db: Db, companyId: string, from: string, to: string): Promise<Map<string, string>> {
    const rows = await db.$queryRaw<{ user_id: string; v: string }[]>`
      SELECT user_id::text, SUM(v)::text AS v FROM (
        SELECT cashier_id AS user_id, subtotal AS v FROM pos.sales WHERE company_id = ${companyId}::uuid AND sale_date BETWEEN ${from}::date AND ${to}::date
        UNION ALL
        SELECT cashier_id, -subtotal FROM pos.returns WHERE company_id = ${companyId}::uuid AND return_date BETWEEN ${from}::date AND ${to}::date
      ) x GROUP BY user_id`;
    return new Map(rows.map((r) => [r.user_id, r.v]));
  }

  async openSessions(db: Db, companyId: string, asOf: string): Promise<number> {
    const rows = await db.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(*) AS n FROM pos.drawer_sessions s JOIN pos.terminal_days d ON d.id = s.day_id
      WHERE s.company_id = ${companyId}::uuid AND s.status = 'OPEN' AND d.business_date <= ${asOf}::date`;
    return Number(rows[0]?.n ?? 0);
  }

  /**
   * ADR-026 §4: the drawer account holds the floats of sessions still open. Both journals of a
   * session are dated on its business day, so a closed session nets to zero there.
   */
  async openFloats(db: Db, companyId: string, asOf: string): Promise<string> {
    const rows = await db.$queryRaw<{ v: string | null }[]>`
      SELECT SUM(s.opening_float)::text AS v FROM pos.drawer_sessions s JOIN pos.terminal_days d ON d.id = s.day_id
      WHERE s.company_id = ${companyId}::uuid AND d.business_date <= ${asOf}::date AND s.status = 'OPEN'`;
    return Money.of(rows[0]?.v ?? '0').toString();
  }

  /** Card/QRIS money of receipts in closed sessions not paid out as of a date (payments − refunds). */
  async cardOutstanding(db: Db, companyId: string, asOf: string): Promise<string> {
    const rows = await db.$queryRaw<{ v: string | null }[]>`
      SELECT (COALESCE((SELECT SUM(p.amount) FROM pos.sale_payments p JOIN pos.sales s ON s.id = p.sale_id
                        JOIN pos.drawer_sessions ds ON ds.id = s.session_id
                        LEFT JOIN pos.provider_settlements st ON st.id = p.settlement_id
                        WHERE s.company_id = ${companyId}::uuid AND p.provider_id IS NOT NULL AND ds.status <> 'OPEN' AND s.sale_date <= ${asOf}::date
                          AND (st.id IS NULL OR st.settle_date > ${asOf}::date)), 0)
            - COALESCE((SELECT SUM(r.refund_amount) FROM pos.returns r JOIN pos.drawer_sessions ds ON ds.id = r.session_id
                        LEFT JOIN pos.provider_settlements st ON st.id = r.settlement_id
                        WHERE r.company_id = ${companyId}::uuid AND r.refund_method = 'ORIGINAL' AND ds.status <> 'OPEN' AND r.return_date <= ${asOf}::date
                          AND (st.id IS NULL OR st.settle_date > ${asOf}::date)), 0))::text AS v`;
    return Money.of(rows[0]?.v ?? '0').toString();
  }

  /** Store vouchers issued in closed sessions minus what was spent in closed sessions, up to a date. */
  async voucherOutstanding(db: Db, companyId: string, asOf: string): Promise<string> {
    const rows = await db.$queryRaw<{ v: string | null }[]>`
      SELECT (COALESCE((SELECT SUM(v.amount) FROM pos.vouchers v JOIN pos.returns r ON r.id = v.source_id JOIN pos.drawer_sessions ds ON ds.id = r.session_id
                        WHERE v.company_id = ${companyId}::uuid AND ds.status <> 'OPEN' AND r.return_date <= ${asOf}::date), 0)
            - COALESCE((SELECT SUM(u.amount) FROM pos.voucher_uses u JOIN pos.vouchers v ON v.id = u.voucher_id JOIN pos.drawer_sessions ds ON ds.id = u.session_id
                        JOIN pos.sales s ON s.id = u.sale_id
                        WHERE v.company_id = ${companyId}::uuid AND ds.status <> 'OPEN' AND s.sale_date <= ${asOf}::date), 0))::text AS v`;
    return Money.of(rows[0]?.v ?? '0').toString();
  }
}
