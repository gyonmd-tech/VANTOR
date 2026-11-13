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

  /** Customers with their sales terms (M5): price list, credit limit, term, salesman, primary address. */
  async customers(db: Db, companyId: string, ids: string[]): Promise<Map<string, CustomerRef>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await db.partner.findMany({
      where: { companyId, id: { in: unique } },
      select: { id: true, code: true, name: true, phone: true, isActive: true, isCustomer: true, customer: true, addresses: { where: { isActive: true }, orderBy: { isPrimary: 'desc' }, take: 1 } },
    });
    return new Map(
      rows.map((r) => [
        r.id,
        {
          id: r.id,
          code: r.code,
          name: r.name,
          isActive: r.isActive,
          isCustomer: r.isCustomer,
          priceListId: r.customer?.priceListId ?? null,
          creditLimit: r.customer?.creditLimit.toFixed(2) ?? '0.00',
          paymentTermDays: r.customer?.paymentTermDays ?? 0,
          salesmanId: r.customer?.salesmanId ?? null,
          cod: r.customer?.cod ?? false,
          phone: r.phone,
          address: r.addresses[0] ? [r.addresses[0].address, r.addresses[0].city].filter(Boolean).join(', ') : null,
        },
      ]),
    );
  }

  /** M7: active customers with a price list, by code/name/phone (the register's F6). */
  async searchCustomers(db: Db, companyId: string, q: string, take = 20): Promise<CustomerRef[]> {
    const term = q.trim();
    const rows = await db.partner.findMany({
      where: { companyId, isActive: true, isCustomer: true, customer: { priceListId: { not: null } }, ...(term ? { OR: [{ code: { contains: term, mode: 'insensitive' } }, { name: { contains: term, mode: 'insensitive' } }, { phone: { contains: term } }] } : {}) },
      select: { id: true },
      orderBy: { name: 'asc' },
      take,
    });
    return [...(await this.customers(db, companyId, rows.map((r) => r.id))).values()];
  }

  /** Customer ids assigned to a salesman (SAL-R09). */
  async customerIdsOfSalesman(db: Db, companyId: string, salesmanId: string): Promise<string[]> {
    const rows = await db.customerProfile.findMany({ where: { salesmanId, partner: { companyId } }, select: { partnerId: true } });
    return rows.map((r) => r.partnerId);
  }
}

export type CustomerRef = {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  isCustomer: boolean;
  priceListId: string | null;
  creditLimit: string;
  paymentTermDays: number;
  salesmanId: string | null;
  /** M6: pays on delivery (DST-R07). */
  cod: boolean;
  phone: string | null;
  address: string | null;
};
