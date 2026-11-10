import { Injectable } from '@nestjs/common';
import type { PrismaService, Tx } from '../../../../platform/prisma/prisma.service.js';

type Db = Tx | PrismaService;

export type SupplierRef = {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  isSupplier: boolean;
  paymentTermDays: number;
  leadTimeDays: number;
  /** ADR-016: accepted over-delivery in % per GR line. */
  overReceiptPct: string;
};

/** What other modules may ask the partners module (purchasing: suppliers and their terms). */
@Injectable()
export class PartnersFacade {
  async suppliers(db: Db, companyId: string, ids: string[]): Promise<Map<string, SupplierRef>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await db.partner.findMany({
      where: { companyId, id: { in: unique } },
      select: { id: true, code: true, name: true, isActive: true, isSupplier: true, supplier: true },
    });
    return new Map(
      rows.map((r) => [
        r.id,
        {
          id: r.id,
          code: r.code,
          name: r.name,
          isActive: r.isActive,
          isSupplier: r.isSupplier,
          paymentTermDays: r.supplier?.paymentTermDays ?? 0,
          leadTimeDays: r.supplier?.leadTimeDays ?? 0,
          overReceiptPct: r.supplier?.overReceiptPct.toString() ?? '0',
        },
      ]),
    );
  }
}
