import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DomainError, Money, Quantity, uuidv7, clock } from '@vantor/domain-kit';
import type { NoReceiptQuoteDto, PosReturnDto, RefundMethod, ReturnCondition } from '@vantor/contracts';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { canAccessBranch, type Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import { assertRefund, assertReturnWindow, assertReturnable, lineAmount, receiptTotals, voucherCode } from '../domain/pos.js';
import { PosScope, dateOnly, jakartaToday, toDate, type Db, type TerminalRow } from './support.js';
import { SessionsService } from './sessions.service.js';
import { PosSalesService, type OfflineSale, type SaleLineIn, type SalePayIn } from './sales.service.js';

type SessionRow = Prisma.PosDrawerSessionGetPayload<object>;
/** M7b: a return recorded on the register offline (ADR-028 §5). */
export type OfflineReturn = { packId: string; at: Date; docNo: string; exchangeClientId: string | null; exchange: OfflineSale | undefined; onExceeds: (lines: { lineNo: number; qty: string; left: string }[]) => Promise<void> };

export type ReturnIn = {
  clientId: string;
  saleId: string;
  lines: { saleLineId: string; qty: string; condition: ReturnCondition }[];
  refundMethod: RefundMethod;
  refundProviderId: string | null;
  refundReference: string | null;
  reason: string;
  overrideToken: string | null;
  exchange: { lines: SaleLineIn[]; payments: SalePayIn[]; expectedTotal: string } | null;
};

/** Returns with a receipt & exchanges (spec m7 P5, POS-R12). */
@Injectable()
export class PosReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingFacade,
    private readonly scope: PosScope,
    private readonly sessions: SessionsService,
    private readonly sales: PosSalesService,
  ) {}

  create(actor: Actor, terminalId: string | undefined, token: string | undefined, dto: ReturnIn): Promise<PosReturnDto> {
    return this.prisma
      .tx(
        async (tx) => {
          const t = await this.scope.device(tx, actor, terminalId, token);
          const prior = await tx.posReturn.findUnique({ where: { clientId: dto.clientId } });
          if (prior) {
            if (prior.terminalId !== t.id || prior.cashierId !== actor.userId) throw new DomainError('POS_CLIENT_ID_MISMATCH', 'clientId sudah dipakai untuk aksi lain');
            return prior.id;
          }
          const s = await this.sessions.lockOpen(tx, actor, t);
          return this.createTx(tx, actor, t, s, dto);
        },
        { timeoutMs: 60_000 },
      )
      .then((id) => this.get(actor, id));
  }

  /** One return inside the caller's transaction; `off` = recorded on the register without internet (M7b). */
  async createTx(tx: Tx, actor: Actor, t: TerminalRow, s: SessionRow, dto: ReturnIn, off?: OfflineReturn): Promise<string> {
    await tx.$queryRaw`SELECT id FROM pos.sales WHERE id = ${dto.saleId}::uuid FOR UPDATE`;
    const sale = await tx.posSale.findFirst({ where: { id: dto.saleId, companyId: actor.companyId }, include: { lines: true, payments: true } });
    if (!sale) throw new DomainError('POS_SALE_NOT_FOUND', 'Struk tidak ditemukan');
    if (sale.branchId !== t.branchId) throw new DomainError('POS_SALE_OTHER_STORE', 'Struk dari toko lain — retur di toko tempat membeli');
    const day = await tx.posTerminalDay.findUniqueOrThrow({ where: { id: s.dayId } });
    const date = dateOnly(day.businessDate);
    const policy = await this.scope.policy(tx, actor.companyId);
    assertReturnWindow(dateOnly(sale.saleDate), date, policy.returnDays);
    await this.scope.accounting.assertPeriodOpen(tx, actor.companyId, date);
    if (dto.exchange && dto.refundMethod !== 'CASH') throw new DomainError('POS_REFUND_INVALID', 'Tukar barang: sisa nilai retur dikembalikan tunai');
    assertRefund(dto.refundMethod, { creditAmount: sale.creditAmount.toString(), hasProvider: sale.payments.some((p) => !!p.providerId) }, dto.refundProviderId);
    if (dto.refundMethod === 'ORIGINAL' && !sale.payments.some((p) => p.providerId === dto.refundProviderId)) throw new DomainError('POS_REFUND_INVALID', 'Kembalikan ke penyedia yang dipakai saat membayar');

    // Lines: same net price as sold; VAT the same way as the receipt.
    const ids = new Set<string>();
    const exceeds: { lineNo: number; qty: string; left: string }[] = [];
    const lines = dto.lines.map((r, i) => {
      if (ids.has(r.saleLineId)) throw new DomainError('POS_RETURN_DUPLICATE_LINE', 'Baris struk dipilih dua kali');
      ids.add(r.saleLineId);
      const l = sale.lines.find((x) => x.id === r.saleLineId);
      if (!l) throw new DomainError('POS_RETURN_LINE_NOT_FOUND', 'Baris struk tidak ditemukan');
      try {
        assertReturnable({ qty: l.qty.toString(), qtyReturned: l.qtyReturned.toString() }, r.qty, `Baris ${l.lineNo}`);
      } catch (e) {
        // POS-R22: an offline return over what is left is still recorded — and reported.
        if (!off) throw e;
        exceeds.push({ lineNo: l.lineNo, qty: r.qty, left: Quantity.of(l.qty.toString()).minus(l.qtyReturned.toString()).toString() });
      }
      return { lineNo: i + 1, l, qty: Quantity.of(r.qty).toString(), condition: r.condition, amount: lineAmount(l.netPrice.toString(), r.qty) };
    });
    const totals = receiptTotals(lines.map((x) => x.amount), { vatRate: sale.vatRate.toString(), pricesIncludeVat: sale.pricesIncludeVat });
    const id = off ? dto.clientId : uuidv7();
    // POS-R12: a return from the store head's amount needs the PIN.
    let overrideId: string | null = null;
    if (!Money.of(totals.total).lessThan(policy.returnPinFrom)) overrideId = (await this.scope.consumeOverride(tx, actor, t.id, dto.overrideToken, 'RETURN', id)).id;
    if (exceeds.length && off) await off.onExceeds(exceeds);
    const docNo = off?.docNo ?? (await this.numbering.next(tx, { companyId: actor.companyId, docType: 'PRN', branchId: t.branchId, date: toDate(date) }));

    // Goods back: good → the sale rack, damaged/expired → the store's quarantine rack, at the cost they left with.
    const quarantine = lines.some((x) => x.condition === 'DAMAGED') ? await this.scope.inventory.returnLocation(tx, actor, t.warehouseId, 'DAMAGED') : null;
    const posted = await this.scope.inventory.receiveAtCost(tx, actor, {
      movementType: 'PRN',
      sourceType: 'PRN',
      sourceId: id,
      sourceNo: docNo,
      lines: lines.map((x) => ({ productId: x.l.productId, locationId: x.condition === 'DAMAGED' ? quarantine! : t.locationId, batchId: null, qtyBase: Quantity.of(x.qty).times(x.l.factor.toString()).toString(), unitCost: x.l.unitCostBase.toString() })),
    });

    // Refund.
    let refundAmount = totals.total;
    let refundMethod: RefundMethod | 'EXCHANGE' = dto.refundMethod;
    let voucherId: string | null = null;
    let exchangeSaleId: string | null = null;
    if (dto.exchange) {
      refundMethod = 'EXCHANGE';
      // The new goods are paid first with the return value; what is left of it is refunded in cash.
      const newTotal = off?.exchange
        ? off.exchange.total
        : receiptTotals((await this.sales.price(tx, actor, t, sale.customerId ? sale.priceListId : await this.scope.pricing.priceListId(tx, actor.companyId, 'RETAIL'), dto.exchange.lines, date)).map((p) => p.amount), await this.scope.tax(tx, actor.companyId)).total;
      const credit = Money.of(totals.total).lessThan(newTotal) ? totals.total : newTotal;
      refundAmount = Money.of(totals.total).minus(credit).round().toString();
      const ex = await this.sales.createTx(tx, actor, t, s.id, { clientId: off?.exchangeClientId ?? uuidv7(), customerId: sale.customerId, lines: dto.exchange.lines, payments: dto.exchange.payments, credit: false, creditOverrideToken: null, expectedTotal: dto.exchange.expectedTotal }, Money.of(credit).greaterThan(0) ? [{ method: 'EXCHANGE', amount: credit, reference: docNo }] : [], off?.exchange);
      exchangeSaleId = ex.id;
    } else if (dto.refundMethod === 'VOUCHER') {
      voucherId = uuidv7();
      const expires = new Date(Date.parse(`${date}T00:00:00Z`) + policy.voucherDays * 86_400_000);
      await tx.posVoucher.create({ data: { id: voucherId, companyId: actor.companyId, code: voucherCode(randomBytes(12)), branchId: t.branchId, amount: totals.total, balance: totals.total, status: 'ACTIVE', source: 'REFUND', sourceId: id, expiresOn: expires, createdBy: actor.userId } });
    } else if (dto.refundMethod === 'CREDIT_NOTE') {
      await this.scope.sales.recordPosCreditNote(tx, { companyId: actor.companyId, customerId: sale.customerId!, returnId: id, docNo, date, amount: totals.total, branchId: t.branchId });
    }
    // Offline the register already paid out; the drawer count at closing shows any gap.
    if (!off && (dto.refundMethod === 'CASH' || refundMethod === 'EXCHANGE')) {
      const cash = Money.of(this.sessions.expected(s, await this.sessions.flows(tx, s)));
      if (Money.of(refundAmount).greaterThan(cash)) throw new DomainError('POS_DRAWER_INSUFFICIENT', `Uang di laci seharusnya ${cash.format()} — tidak cukup untuk refund tunai`);
    }

    await tx.posReturn.create({
      data: {
        id,
        companyId: actor.companyId,
        clientId: dto.clientId,
        docNo,
        terminalId: t.id,
        sessionId: s.id,
        branchId: t.branchId,
        warehouseId: t.warehouseId,
        cashierId: actor.userId,
        saleId: sale.id,
        customerId: sale.customerId,
        exchangeSaleId,
        returnDate: toDate(date),
        refundMethod,
        refundProviderId: dto.refundMethod === 'ORIGINAL' ? dto.refundProviderId : null,
        refundReference: dto.refundReference,
        subtotal: totals.subtotal,
        vatAmount: totals.vatAmount,
        total: totals.total,
        refundAmount,
        costAmount: Money.of(posted.value).round().toString(),
        voucherId,
        overrideId,
        reason: dto.reason,
        occurredAt: off?.at ?? clock.now(),
        offline: !!off,
        packId: off?.packId ?? null,
        lines: { create: lines.map((x) => ({ id: uuidv7(), lineNo: x.lineNo, saleLineId: x.l.id, productId: x.l.productId, uomCode: x.l.uomCode, factor: x.l.factor, qty: x.qty, netPrice: x.l.netPrice, amount: x.amount, condition: x.condition, unitCostBase: x.l.unitCostBase })) },
      },
    });
    for (const x of lines) {
      // An offline over-return (RETURN_EXCEEDS) is kept in full on the return; the receipt line stops at its quantity.
      const left = Quantity.of(x.l.qty.toString()).minus(x.l.qtyReturned.toString());
      const inc = Quantity.of(x.qty).greaterThan(left) ? left : Quantity.of(x.qty);
      if (inc.greaterThan(0)) await tx.posSaleLine.update({ where: { id: x.l.id }, data: { qtyReturned: { increment: inc.toString() } } });
    }
    const room = Money.of(sale.total.toString()).minus(sale.returnedAmount.toString());
    const back = Money.of(totals.total).greaterThan(room) ? room : Money.of(totals.total);
    if (back.greaterThan(0)) await tx.posSale.update({ where: { id: sale.id }, data: { returnedAmount: { increment: back.round().toString() } } });
    await this.audit.record(tx, actor, { action: 'CREATE', entity: 'pos.return', entityId: id, after: { docNo, sale: sale.docNo, total: totals.total, refundMethod, reason: dto.reason } });
    return id;
  }

  async get(actor: Actor, id: string): Promise<PosReturnDto> {
    const r = await this.prisma.posReturn.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
    if (!r) throw new DomainError('POS_RETURN_NOT_FOUND', 'Retur tidak ditemukan');
    if (!canAccessBranch(actor, r.branchId)) throw new DomainError('POS_BRANCH_FORBIDDEN', 'Anda tidak punya akses ke toko ini');
    return this.dto(this.prisma, actor, r);
  }

  private async dto(db: Db, actor: Actor, r: NonNullable<Awaited<ReturnType<PrismaService['posReturn']['findFirst']>>> & { lines: { id: string; lineNo: number; productId: string; uomCode: string; qty: { toString(): string }; netPrice: { toFixed(n: number): string }; amount: { toFixed(n: number): string }; condition: string }[] }): Promise<PosReturnDto> {
    const t = await db.posTerminal.findUniqueOrThrow({ where: { id: r.terminalId } });
    const sale = r.saleId ? await db.posSale.findUniqueOrThrow({ where: { id: r.saleId }, select: { id: true, docNo: true } }) : null;
    const products = await this.scope.products.byIds(db, actor.companyId, r.lines.map((l) => l.productId));
    const names = await this.scope.names(db, actor.companyId, [r.cashierId]);
    const c = r.customerId ? (await this.scope.partners.customers(db, actor.companyId, [r.customerId])).get(r.customerId) : undefined;
    const b = (await this.scope.org.branchContacts(db, actor.companyId, [r.branchId])).get(r.branchId);
    const v = r.voucherId ? await db.posVoucher.findUnique({ where: { id: r.voucherId } }) : null;
    const prov = r.refundProviderId ? await db.posPaymentProvider.findUnique({ where: { id: r.refundProviderId }, select: { name: true } }) : null;
    return {
      id: r.id,
      docNo: r.docNo,
      sale,
      noReceipt: r.noReceipt,
      terminal: { id: t.id, code: t.code, name: t.name },
      branch: { id: r.branchId, code: b?.code ?? '?', name: b?.name ?? '?' },
      cashier: { id: r.cashierId, fullName: names.get(r.cashierId) ?? '?' },
      customer: c ? { id: c.id, code: c.code, name: c.name } : null,
      returnDate: dateOnly(r.returnDate),
      createdAt: r.createdAt.toISOString(),
      lines: r.lines.map((l) => ({ id: l.id, lineNo: l.lineNo, productId: l.productId, code: products.get(l.productId)?.code ?? '?', name: products.get(l.productId)?.name ?? '?', uomCode: l.uomCode, qty: l.qty.toString(), netPrice: l.netPrice.toFixed(4), amount: l.amount.toFixed(2), condition: l.condition as ReturnCondition })),
      subtotal: r.subtotal.toFixed(2),
      vatAmount: r.vatAmount.toFixed(2),
      total: r.total.toFixed(2),
      refundMethod: r.refundMethod as PosReturnDto['refundMethod'],
      refundAmount: r.refundAmount.toFixed(2),
      refundProvider: prov?.name ?? null,
      voucher: v ? { code: v.code, amount: v.amount.toFixed(2), expiresOn: dateOnly(v.expiresOn) } : null,
      exchangeSale: r.exchangeSaleId ? await this.sales.get(actor, r.exchangeSaleId) : null,
      reason: r.reason,
      receiptWidth: t.receiptWidth,
      store: await this.scope.storeInfo(db, actor.companyId, r.branchId),
    };
  }

  /** Today's date for the register (shown on the return screen). */
  today(): string {
    return jakartaToday();
  }

  // ── Return without a receipt (spec m7c C10, POS-R27) ──

  /** POS-R27: the lowest net price of this unit at this store in the last 30 days, else today's retail price. */
  async noReceiptPrice(db: Db, actor: Actor, t: TerminalRow, productId: string, uomCode: string): Promise<{ unitPrice: string; source: 'MIN_30D' | 'RETAIL' }> {
    const rows = await db.$queryRaw<{ p: string | null }[]>`
      SELECT MIN(l.net_price)::text AS p FROM pos.sale_lines l JOIN pos.sales s ON s.id = l.sale_id
      WHERE s.company_id = ${actor.companyId}::uuid AND s.branch_id = ${t.branchId}::uuid AND s.sale_date >= (${clock.today()}::date - 30)
        AND l.product_id = ${productId}::uuid AND l.uom_code = ${uomCode} AND NOT l.is_bonus AND l.net_price > 0`;
    if (rows[0]?.p) return { unitPrice: Money.of(rows[0].p).toString(), source: 'MIN_30D' };
    const retail = await this.scope.pricing.priceListId(db, actor.companyId, 'RETAIL');
    const price = (await this.scope.pricing.listPrices(db, { companyId: actor.companyId, priceListId: retail, branchId: t.branchId })).get(`${productId}|${uomCode}`);
    if (!price) throw new DomainError('POS_PRICE_MISSING', 'Barang ini belum punya harga ritel — retur tanpa struk tidak bisa dihitung');
    return { unitPrice: Money.of(price).toString(), source: 'RETAIL' };
  }

  async noReceiptQuote(actor: Actor, terminalId: string | undefined, token: string | undefined, q: { productId: string; uomCode: string }): Promise<NoReceiptQuoteDto> {
    const t = await this.scope.device(this.prisma, actor, terminalId, token);
    const p = (await this.scope.products.byIds(this.prisma, actor.companyId, [q.productId])).get(q.productId);
    if (!p) throw new DomainError('POS_PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
    const price = await this.noReceiptPrice(this.prisma, actor, t, q.productId, q.uomCode);
    const policy = await this.scope.policy(this.prisma, actor.companyId);
    return { productId: p.id, code: p.code, name: p.name, uomCode: q.uomCode, ...price, limits: { maxAmount: policy.noReceiptMax, perDay: policy.noReceiptPerDay, usedToday: await this.noReceiptToday(this.prisma, actor) } };
  }

  private noReceiptToday(db: Db, actor: Actor): Promise<number> {
    return db.posReturn.count({ where: { companyId: actor.companyId, cashierId: actor.userId, noReceipt: true, returnDate: toDate(jakartaToday()) } });
  }

  createNoReceipt(actor: Actor, terminalId: string | undefined, token: string | undefined, dto: { clientId: string; lines: { productId: string; uomCode: string; qty: string; condition: ReturnCondition }[]; refundMethod: 'CASH' | 'VOUCHER'; reason: string; overrideToken: string }): Promise<PosReturnDto> {
    return this.prisma
      .tx(
        async (tx) => {
          const t = await this.scope.device(tx, actor, terminalId, token);
          const prior = await tx.posReturn.findUnique({ where: { clientId: dto.clientId } });
          if (prior) {
            if (prior.terminalId !== t.id || prior.cashierId !== actor.userId) throw new DomainError('POS_CLIENT_ID_MISMATCH', 'clientId sudah dipakai untuk aksi lain');
            return prior.id;
          }
          const s = await this.sessions.lockOpen(tx, actor, t);
          const day = await tx.posTerminalDay.findUniqueOrThrow({ where: { id: s.dayId } });
          const date = dateOnly(day.businessDate);
          await this.scope.accounting.assertPeriodOpen(tx, actor.companyId, date);
          const policy = await this.scope.policy(tx, actor.companyId);
          const products = await this.scope.products.saleInfo(tx, actor.companyId, dto.lines.map((l) => l.productId));
          const costs = await this.scope.inventory.avgCosts(tx, actor.companyId, dto.lines.map((l) => l.productId));
          const lines = [];
          for (const [i, l] of dto.lines.entries()) {
            const p = products.get(l.productId);
            if (!p || !p.isActive) throw new DomainError('POS_PRODUCT_NOT_FOUND', 'Produk tidak ditemukan atau nonaktif');
            const factor = l.uomCode === p.baseUom ? '1' : p.factors.get(l.uomCode);
            if (!factor) throw new DomainError('POS_UOM_INVALID', `${p.code} tidak punya satuan ${l.uomCode}`);
            const { unitPrice } = await this.noReceiptPrice(tx, actor, t, l.productId, l.uomCode);
            lines.push({ lineNo: i + 1, productId: p.id, uomCode: l.uomCode, factor, qty: Quantity.of(l.qty).toString(), netPrice: unitPrice, amount: lineAmount(unitPrice, l.qty), condition: l.condition, unitCostBase: costs.get(p.id) ?? '0' });
          }
          const totals = receiptTotals(lines.map((x) => x.amount), await this.scope.tax(tx, actor.companyId));
          // POS-R27: limits per return and per cashier per day; the store head always approves.
          if (Money.of(totals.total).greaterThan(policy.noReceiptMax)) throw new DomainError('POS_NO_RECEIPT_LIMIT', `Retur tanpa struk maksimal ${Money.of(String(policy.noReceiptMax)).format()} — minta Kepala Toko menangani`);
          if ((await this.noReceiptToday(tx, actor)) >= policy.noReceiptPerDay) throw new DomainError('POS_NO_RECEIPT_LIMIT', `Batas ${policy.noReceiptPerDay} retur tanpa struk per hari sudah tercapai`);
          const id = uuidv7();
          const overrideId = (await this.scope.consumeOverride(tx, actor, t.id, dto.overrideToken, 'RETURN', id)).id;
          const docNo = await this.numbering.next(tx, { companyId: actor.companyId, docType: 'PRN', branchId: t.branchId, date: toDate(date) });
          const quarantine = lines.some((x) => x.condition === 'DAMAGED') ? await this.scope.inventory.returnLocation(tx, actor, t.warehouseId, 'DAMAGED') : null;
          const posted = await this.scope.inventory.receiveAtCost(tx, actor, {
            movementType: 'PRN',
            sourceType: 'PRN',
            sourceId: id,
            sourceNo: docNo,
            lines: lines.map((x) => ({ productId: x.productId, locationId: x.condition === 'DAMAGED' ? quarantine! : t.locationId, batchId: null, qtyBase: Quantity.of(x.qty).times(x.factor).toString(), unitCost: x.unitCostBase })),
          });
          let voucherId: string | null = null;
          if (dto.refundMethod === 'VOUCHER') {
            voucherId = uuidv7();
            const expires = new Date(Date.parse(`${date}T00:00:00Z`) + policy.voucherDays * 86_400_000);
            await tx.posVoucher.create({ data: { id: voucherId, companyId: actor.companyId, code: voucherCode(randomBytes(12)), branchId: t.branchId, amount: totals.total, balance: totals.total, status: 'ACTIVE', source: 'REFUND', sourceId: id, expiresOn: expires, createdBy: actor.userId } });
          }
          await tx.posReturn.create({
            data: {
              id,
              companyId: actor.companyId,
              clientId: dto.clientId,
              docNo,
              terminalId: t.id,
              sessionId: s.id,
              branchId: t.branchId,
              warehouseId: t.warehouseId,
              cashierId: actor.userId,
              saleId: null,
              noReceipt: true,
              customerId: null,
              returnDate: toDate(date),
              refundMethod: dto.refundMethod,
              subtotal: totals.subtotal,
              vatAmount: totals.vatAmount,
              total: totals.total,
              refundAmount: totals.total,
              costAmount: Money.of(posted.value).round().toString(),
              voucherId,
              overrideId,
              reason: dto.reason,
              lines: { create: lines.map((x) => ({ id: uuidv7(), lineNo: x.lineNo, saleLineId: null, productId: x.productId, uomCode: x.uomCode, factor: x.factor, qty: x.qty, netPrice: x.netPrice, amount: x.amount, condition: x.condition, unitCostBase: x.unitCostBase })) },
            },
          });
          await this.audit.record(tx, actor, { action: 'CREATE_NO_RECEIPT', entity: 'pos.return', entityId: id, after: { docNo, total: totals.total, refundMethod: dto.refundMethod, reason: dto.reason } });
          return id;
        },
        { timeoutMs: 60_000 },
      )
      .then((id) => this.get(actor, id));
  }
}
