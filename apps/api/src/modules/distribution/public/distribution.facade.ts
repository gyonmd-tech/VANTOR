import { Injectable } from '@nestjs/common';
import { Money } from '@vantor/domain-kit';
import type { PrismaService, Tx } from '../../../platform/prisma/prisma.service.js';

type Db = Tx | PrismaService;

/** What other modules may ask the distribution module (Accounting: Kas Sopir reconciliation at close). */
@Injectable()
export class DistributionFacade {
  /**
   * DST-R12: money drivers still hold as of a date = cash advance + cash collected of every trip
   * that had departed and was not settled yet on that (Jakarta) day.
   */
  async driverCashOutstanding(db: Db, companyId: string, asOf: string): Promise<string> {
    const day = new Date(`${asOf}T00:00:00Z`);
    const rows = await db.$queryRaw<{ v: string | null }[]>`
      SELECT (COALESCE(SUM(t.cash_advance), 0) + COALESCE(SUM((
          SELECT SUM(c.amount) FROM distribution.trip_collections c
          WHERE c.trip_id = t.id AND c.method <> 'GIRO' AND (c.created_at AT TIME ZONE 'Asia/Jakarta')::date <= ${day}::date)), 0))::text AS v
      FROM distribution.trips t
      LEFT JOIN distribution.trip_settlements s ON s.trip_id = t.id
      WHERE t.company_id = ${companyId}::uuid AND t.departed_at IS NOT NULL
        AND (t.departed_at AT TIME ZONE 'Asia/Jakarta')::date <= ${day}::date
        AND (s.id IS NULL OR s.settle_date > ${day}::date)`;
    return Money.of(rows[0]?.v ?? '0').toString();
  }
}
