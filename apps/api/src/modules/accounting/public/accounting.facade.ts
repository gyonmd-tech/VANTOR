import { Injectable } from '@nestjs/common';
import { DomainError } from '@vantor/domain-kit';
import type { PrismaService, Tx } from '../../../platform/prisma/prisma.service.js';
import { periodLabel, periodOf } from '../domain/periods.js';

type Db = Tx | PrismaService;

/** What other modules may ask Accounting (ADR-018): is the period of a document date still open? */
@Injectable()
export class AccountingFacade {
  async assertPeriodOpen(db: Db, companyId: string, date: string): Promise<void> {
    const p = periodOf(date);
    const row = await db.fiscalPeriod.findUnique({ where: { companyId_year_month: { companyId, year: p.year, month: p.month } }, select: { status: true } });
    if (row?.status === 'CLOSED') {
      throw new DomainError('ACC_PERIOD_CLOSED', `Periode ${periodLabel(p)} sudah ditutup. Pakai tanggal di periode yang masih terbuka.`);
    }
  }
}
