import { Injectable } from '@nestjs/common';
import { DomainError, Money, Quantity, uuidv7, clock } from '@vantor/domain-kit';
import { Prisma } from '../../../generated/prisma/client.js';
import {
  PROVIDER_METHODS,
  type Paginated,
  type PaymentMethod,
  type PosCatalogItem,
  type PosQuickItemsDto,
  type VoidIn,
  type PricedLineDto,
  type SaleDto,
  type SaleListQuery,
  type SalePreviewDto,
  type SaleSummaryDto,
  type VoucherDto,
} from '@vantor/contracts';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { canAccessBranch, type Actor } from '../../../platform/auth/actor.js';
import { NumberingFacade } from '../../core/numbering/public/numbering.facade.js';
import type { CustomerRef } from '../../core/partners/public/partners.facade.js';
import { bonusProductIds, creditDecision, discountAuthority, priceLines, receiptFigures, receiptTotals, settlePayments, type PaymentLine, type Promo } from '../domain/pos.js';
import { PosScope, dateOnly, jakartaToday, toDate, type Db, type TerminalRow } from './support.js';
import { SessionsService } from './sessions.service.js';
import { PosControlsService } from './controls.service.js';

export type SaleLineIn = { productId: string; uomCode: string; qty: string; discPct: string; overrideToken: string | null; weightSource?: 'SCALE' | 'MANUAL' | 'BARCODE' | null };
export type SalePayIn = { method: PaymentMethod; providerId: string | null; reference: string | null; amount: string; voucherCode: string | null };
export type SaleIn = { clientId: string; customerId: string | null; lines: SaleLineIn[]; payments: SalePayIn[]; credit: boolean; creditOverrideToken: string | null; expectedTotal: string; occurredAt?: string; voids?: VoidIn[] };
type Priced = PricedLineDto & { factor: string; promotionId: string | null; overrideToken: string | null };
/** The register's own figures of a line (M7b, kept when they differ from the server, POS-R17). */
export type TerminalLine = { id: string; productId: string; uomCode: string; qty: string; discPct: string; listPrice: string; promoPct: string; netPrice: string; amount: string; isBonus: boolean; promotionId: string | null };
/**
 * M7b: a receipt made offline (ADR-028 §5). Priced with the pack's snapshot; when the register's total
 * differs, its own lines are kept and the difference is reported (`onPriceDiff`), never refused.
 */
export type OfflineSale = { packId: string; at: Date; docNo: string; snapshotHash: string; priced: TerminalLine[]; total: string; onPriceDiff: (terminal: string, server: string) => Promise<void> };
type SaleRow = Prisma.PosSaleGetPayload<{ include: { lines: true; payments: true } }>;

/** Register sales (spec m7 P3/P4): server-side prices & promos (POS-R08), payments (POS-R10/R11), bon (POS-R09), stock out (POS-R16). */
@Injectable()
export class PosSalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingFacade,
    private readonly scope: PosScope,
    private readonly sessions: SessionsService,
    private readonly controls: PosControlsService,
  ) {}

  // ── Catalog (cached in the browser for fast scanning) ──
  async catalog(actor: Actor, terminalId?: string, token?: string): Promise<PosCatalogItem[]> {
    const t = await this.scope.device(this.prisma, actor, terminalId, token);
    const retail = await this.scope.pricing.priceListId(this.prisma, actor.companyId, 'RETAIL');
    const prices = await this.scope.pricing.listPrices(this.prisma, { companyId: actor.companyId, priceListId: retail, branchId: t.branchId });
    const products = await this.scope.products.catalog(this.prisma, actor.companyId);
    return products.map((p) => ({ productId: p.id, code: p.code, name: p.name, categoryId: p.categoryId, baseUom: p.baseUom, soldByWeight: p.soldByWeight, barcodes: p.barcodes, uoms: p.uoms.map((u) => ({ ...u, price: prices.get(`${p.id}|${u.code}`) ?? null })) }));
  }

  async quick(actor: Actor, terminalId?: string, token?: string): Promise<PosQuickItemsDto> {
    const t = await this.scope.device(this.prisma, actor, terminalId, token);
    return this.quickItems(this.prisma, actor.companyId, t.branchId);
  }

  /** The store's 24 best sellers of the last 30 days (by base quantity), topped up from the catalog. */
  async quickItems(db: Db, companyId: string, branchId: string): Promise<PosQuickItemsDto> {
    const top = await db.$queryRaw<{ product_id: string }[]>`
      SELECT l.product_id FROM pos.sale_lines l JOIN pos.sales s ON s.id = l.sale_id
      WHERE s.company_id = ${companyId}::uuid AND s.branch_id = ${branchId}::uuid AND s.sale_date >= (${clock.today()}::date - 30) AND NOT l.is_bonus
      GROUP BY l.product_id ORDER BY SUM(l.qty * l.factor) DESC LIMIT 24`;
    const ids = top.map((r) => r.product_id);
    if (ids.length < 24) {
      const retail = await this.scope.pricing.priceListId(db, companyId, 'RETAIL');
      const prices = await this.scope.pricing.listPrices(db, { companyId, priceListId: retail, branchId });
      for (const p of await this.scope.products.catalog(db, companyId)) {
        if (ids.length >= 24) break;
        if (!ids.includes(p.id) && prices.has(`${p.id}|${p.baseUom}`)) ids.push(p.id);
      }
    }
    const info = await this.scope.products.saleInfo(db, companyId, ids);
    const cats = await this.scope.products.categories(db, companyId, [...info.values()].map((p) => p.categoryId).filter((x): x is string => !!x));
    return { productIds: ids, categories: [...cats.values()].map((c) => ({ id: c.id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name)) };
  }

  async customers(actor: Actor, terminalId: string | undefined, token: string | undefined, q: string) {
    await this.scope.device(this.prisma, actor, terminalId, token);
    const rows = await this.scope.partners.searchCustomers(this.prisma, actor.companyId, q, 15);
    const lists = await this.prisma.priceList.findMany({ where: { id: { in: rows.map((r) => r.priceListId!).filter(Boolean) } }, select: { id: true, code: true } });
    return rows.map((c) => ({ id: c.id, code: c.code, name: c.name, phone: c.phone, priceList: lists.find((l) => l.id === c.priceListId)?.code ?? '?', creditLimit: c.creditLimit, termDays: c.paymentTermDays }));
  }

  // ── Pricing ──
  private async customer(db: Db, actor: Actor, id: string): Promise<CustomerRef> {
    const c = (await this.scope.partners.customers(db, actor.companyId, [id])).get(id);
    if (!c || !c.isActive || !c.isCustomer || !c.priceListId) throw new DomainError('POS_CUSTOMER_NOT_FOUND', 'Pelanggan grosir tidak ditemukan atau belum punya daftar harga');
    return c;
  }

  /** POS-R08: the customer's price list (wholesale) or the store's RETAIL list; one best promo per line; free goods as their own lines. */
  async price(db: Db, actor: Actor, t: TerminalRow, priceListId: string, lines: SaleLineIn[], date: string): Promise<Priced[]> {
    const promos = await this.scope.pricing.promotions(db, { companyId: actor.companyId, priceListId, date });
    const prices = await this.scope.pricing.listPrices(db, { companyId: actor.companyId, priceListId, branchId: t.branchId, date });
    const products = await this.scope.products.saleInfo(db, actor.companyId, [...lines.map((l) => l.productId), ...bonusProductIds(promos)]);
    // ADR-028 §1: the same pure pricing as the register's offline pack.
    return priceLines(lines, {
      product: (id) => {
        const p = products.get(id);
        return p ? { id: p.id, code: p.code, name: p.name, baseUom: p.baseUom, categoryId: p.categoryId, isActive: p.isActive, factors: Object.fromEntries(p.factors) } : undefined;
      },
      price: (pid, uom) => prices.get(`${pid}|${uom}`) ?? null,
      promos,
    });
  }

  async preview(actor: Actor, terminalId: string | undefined, token: string | undefined, dto: { customerId: string | null; lines: SaleLineIn[] }): Promise<SalePreviewDto> {
    const t = await this.scope.device(this.prisma, actor, terminalId, token);
    const c = dto.customerId ? await this.customer(this.prisma, actor, dto.customerId) : null;
    const priceListId = c?.priceListId ?? (await this.scope.pricing.priceListId(this.prisma, actor.companyId, 'RETAIL'));
    const lines = await this.price(this.prisma, actor, t, priceListId, dto.lines, jakartaToday());
    const figures = receiptFigures(lines, await this.scope.tax(this.prisma, actor.companyId));
    let customer: SalePreviewDto['customer'] = null;
    if (c) {
      const cr = await this.scope.sales.creditExposure(this.prisma, actor.companyId, c.id);
      const list = await this.prisma.priceList.findUniqueOrThrow({ where: { id: c.priceListId! }, select: { code: true } });
      customer = { id: c.id, code: c.code, name: c.name, priceList: list.code, creditLimit: c.creditLimit, exposure: cr.exposure, overdueDays: cr.overdueDays, termDays: c.paymentTermDays };
    }
    return { customer, lines: lines.map(strip), ...figures };
  }

  // ── Sale ──
  create(actor: Actor, terminalId: string | undefined, token: string | undefined, dto: SaleIn): Promise<SaleDto> {
    return this.prisma
      .tx(
        async (tx) => {
          const t = await this.scope.device(tx, actor, terminalId, token);
          const prior = await tx.posSale.findUnique({ where: { clientId: dto.clientId } });
          if (prior) {
            // POS-R04: the same receipt sent again (retry, offline queue) answers with the stored one.
            if (prior.terminalId !== t.id || prior.cashierId !== actor.userId) throw new DomainError('POS_CLIENT_ID_MISMATCH', 'clientId sudah dipakai untuk aksi lain');
            return prior.id;
          }
          if (dto.payments.some((p) => p.method === 'EXCHANGE')) throw new DomainError('POS_PAYMENT_INVALID', 'Metode tukar barang hanya lewat retur');
          const s = await this.sessions.lockOpen(tx, actor, t);
          const sale = await this.createTx(tx, actor, t, s.id, dto, []);
          // POS-R28: lines taken off this cart before payment.
          await this.controls.recordVoids(tx, t, actor.userId, s.id, dto.voids ?? [], sale.id, false);
          return sale.id;
        },
        { timeoutMs: 60_000 },
      )
      .then((id) => this.get(actor, id));
  }

  /** One receipt inside the caller's transaction (also used for the new goods of an exchange). */
  async createTx(tx: Tx, actor: Actor, t: TerminalRow, sessionId: string, dto: SaleIn, extraPayments: PaymentLine[], off?: OfflineSale): Promise<{ id: string; total: string }> {
    const day = await tx.posDrawerSession.findUniqueOrThrow({ where: { id: sessionId }, select: { dayId: true } });
    const businessDate = dateOnly((await tx.posTerminalDay.findUniqueOrThrow({ where: { id: day.dayId } })).businessDate);
    await this.scope.accounting.assertPeriodOpen(tx, actor.companyId, businessDate);
    const c = dto.customerId ? await this.customer(tx, actor, dto.customerId) : null;
    const priceListId = c?.priceListId ?? (await this.scope.pricing.priceListId(tx, actor.companyId, 'RETAIL'));
    const tax = await this.scope.tax(tx, actor.companyId);
    const lines = off ? await this.offlineLines(tx, actor, dto, off, tax) : await this.price(tx, actor, t, priceListId, dto.lines, businessDate);
    const totals = receiptTotals(lines.map((l) => l.amount), tax);
    // The register showed a total; prices or promos changed since → reload, don't charge silently.
    if (!off && Money.of(totals.total).minus(dto.expectedTotal).raw.abs().greaterThan(1)) {
      throw new DomainError('POS_PRICE_CONFLICT', `Harga/promo berubah: total sekarang ${Money.of(totals.total).format()} (layar ${Money.of(dto.expectedTotal).format()}) — muat ulang harga`);
    }
    // Offline receipts keep the id the register gave them (returns refer to it before any sync).
    const id = off ? dto.clientId : uuidv7();
    // POS-R03: discounts above the cashier's limit need the store head (one approval may cover several lines).
    const policy = await this.scope.policy(tx, actor.companyId);
    const overrideOf = new Map<string, string>();
    for (const l of lines.filter((x) => !x.isBonus)) {
      if (discountAuthority(l.discPct, { cashier: policy.maxDiscountCashier, head: policy.maxDiscountHead }) === 'PIN') {
        if (!l.overrideToken) throw new DomainError('POS_OVERRIDE_REQUIRED', `Diskon ${l.discPct}% untuk ${l.code} perlu PIN Kepala Toko`);
        if (!overrideOf.has(l.overrideToken)) overrideOf.set(l.overrideToken, (await this.scope.consumeOverride(tx, actor, t.id, l.overrideToken, 'DISCOUNT', id)).id);
      }
    }
    // Payments: providers & vouchers are checked here; amounts by the domain (POS-R10/R11).
    const providers = new Map((await tx.posPaymentProvider.findMany({ where: { companyId: actor.companyId, id: { in: dto.payments.map((p) => p.providerId).filter((x): x is string => !!x) } } })).map((p) => [p.id, p]));
    const vouchers: { id: string; amount: string }[] = [];
    for (const p of dto.payments) {
      if ((PROVIDER_METHODS as readonly string[]).includes(p.method)) {
        const pr = p.providerId ? providers.get(p.providerId) : undefined;
        if (!pr || !pr.isActive || pr.method !== p.method) throw new DomainError('POS_PROVIDER_INVALID', `Penyedia ${p.method} tidak valid`);
      }
      if (p.method === 'VOUCHER') {
        if (!p.voucherCode) throw new DomainError('POS_VOUCHER_REQUIRED', 'Isi kode voucher');
        const v = await tx.posVoucher.findUnique({ where: { companyId_code: { companyId: actor.companyId, code: p.voucherCode.toUpperCase() } } });
        if (!v) throw new DomainError('POS_VOUCHER_NOT_FOUND', `Voucher ${p.voucherCode} tidak ditemukan`);
        await tx.$queryRaw`SELECT id FROM pos.vouchers WHERE id = ${v.id}::uuid FOR UPDATE`;
        const fresh = await tx.posVoucher.findUniqueOrThrow({ where: { id: v.id } });
        if (fresh.status !== 'ACTIVE') throw new DomainError('POS_VOUCHER_CONFLICT', `Voucher ${fresh.code} sudah ${fresh.status === 'USED' ? 'terpakai' : 'kedaluwarsa'}`);
        if (dateOnly(fresh.expiresOn) < businessDate) throw new DomainError('POS_VOUCHER_CONFLICT', `Voucher ${fresh.code} kedaluwarsa ${dateOnly(fresh.expiresOn)}`);
        if (Money.of(p.amount).greaterThan(fresh.balance.toString())) throw new DomainError('POS_VOUCHER_BALANCE', `Sisa voucher ${fresh.code} ${Money.of(fresh.balance.toString()).format()}`);
        vouchers.push({ id: fresh.id, amount: Money.of(p.amount).round().toString() });
      }
    }
    const pay = settlePayments(totals.total, [...extraPayments, ...dto.payments.map((p) => ({ method: p.method, amount: p.amount, providerId: p.providerId, reference: p.reference }))], { allowCredit: dto.credit && !!c });
    // POS-R09: a bon needs a wholesale customer with credit; above the limit only with the store head's PIN.
    if (Money.of(pay.credit).greaterThan(0)) {
      const cr = await this.scope.sales.creditExposure(tx, actor.companyId, c!.id);
      const decision = creditDecision({ creditLimit: c!.creditLimit, termDays: c!.paymentTermDays, exposure: cr.exposure, amount: pay.credit, overdueDays: cr.overdueDays, overdueThreshold: await this.scope.overdueThreshold(tx, actor.companyId), tolerancePct: policy.creditTolerancePct });
      if (decision === 'PIN') await this.scope.consumeOverride(tx, actor, t.id, dto.creditOverrideToken, 'CREDIT_LIMIT', id);
    }
    // POS-R16: goods leave the sale rack now (stores may go negative → exceptions list).
    const docNo = off?.docNo ?? (await this.numbering.next(tx, { companyId: actor.companyId, docType: 'POS', branchId: t.branchId, date: toDate(businessDate) }));
    const qtyBy = new Map<string, Quantity>();
    for (const l of lines) qtyBy.set(l.productId, (qtyBy.get(l.productId) ?? Quantity.zero()).plus(Quantity.of(l.qty).times(l.factor)));
    const posted = await this.scope.inventory.issue(tx, actor, { movementType: 'POS', sourceType: 'POS', sourceId: id, sourceNo: docNo, warehouseId: t.warehouseId, locationId: t.locationId, lines: [...qtyBy.entries()].map(([productId, q]) => ({ productId, qtyBase: q.toString() })) });
    const costOf = new Map(posted.lines.map((l) => [l.productId, l.unitCost]));
    const gross = Money.sum(lines.filter((l) => !l.isBonus).map((l) => Money.of(l.listPrice).times(l.qty))).round();
    const net = Money.sum(lines.map((l) => Money.of(l.amount))).round();
    // Each priced line's own input line (bonus lines have none).
    let nb = 0;
    const nonBonusIndex = lines.map((l) => (l.isBonus ? -1 : nb++));
    await tx.posSale.create({
      data: {
        id,
        companyId: actor.companyId,
        clientId: dto.clientId,
        docNo,
        terminalId: t.id,
        sessionId,
        branchId: t.branchId,
        warehouseId: t.warehouseId,
        locationId: t.locationId,
        cashierId: actor.userId,
        customerId: c?.id ?? null,
        priceListId,
        saleDate: toDate(businessDate),
        occurredAt: off?.at ?? (dto.occurredAt ? new Date(dto.occurredAt) : clock.now()),
        offline: !!off,
        packId: off?.packId ?? null,
        vatRate: tax.vatRate,
        pricesIncludeVat: tax.pricesIncludeVat,
        grossAmount: gross.toString(),
        discountAmount: gross.minus(net).round().toString(),
        subtotal: totals.subtotal,
        vatAmount: totals.vatAmount,
        total: totals.total,
        paidAmount: pay.tendered,
        changeAmount: pay.change,
        creditAmount: pay.credit,
        costAmount: Money.zero().minus(posted.value).round().toString(),
        lines: {
          create: lines.map((l, i) => ({
            // Offline: the register's own line ids (same order as its priced lines).
            id: off?.priced[i]?.id ?? uuidv7(),
            weightSource: l.isBonus ? null : (dto.lines[nonBonusIndex[i]!]?.weightSource ?? null),
            lineNo: i + 1,
            productId: l.productId,
            uomCode: l.uomCode,
            factor: l.factor,
            qty: l.qty,
            listPrice: l.listPrice,
            promoPct: l.promoPct,
            discPct: l.discPct,
            netPrice: l.netPrice,
            amount: l.amount,
            promotionId: l.promotionId,
            isBonus: l.isBonus,
            overrideId: l.overrideToken ? (overrideOf.get(l.overrideToken) ?? null) : null,
            unitCostBase: costOf.get(l.productId) ?? '0',
          })),
        },
        payments: {
          create: [
            ...extraPayments.map((p) => ({ id: uuidv7(), method: p.method, amount: Money.of(p.amount).round().toString(), reference: p.reference ?? null })),
            ...dto.payments.map((p) => ({ id: uuidv7(), method: p.method, providerId: p.providerId, reference: p.reference, amount: Money.of(p.amount).round().toString(), voucherId: p.method === 'VOUCHER' ? (vouchers.shift()?.id ?? null) : null })),
          ],
        },
      },
    });
    for (const p of await tx.posSalePayment.findMany({ where: { saleId: id, method: 'VOUCHER' } })) {
      const v = await tx.posVoucher.findUniqueOrThrow({ where: { id: p.voucherId! } });
      const left = Money.of(v.balance.toString()).minus(p.amount.toString()).round();
      await tx.posVoucher.update({ where: { id: v.id }, data: { balance: left.toString(), status: left.isZero() ? 'USED' : 'ACTIVE' } });
      await tx.posVoucherUse.create({ data: { id: uuidv7(), voucherId: v.id, saleId: id, sessionId, amount: p.amount } });
    }
    if (Money.of(pay.credit).greaterThan(0)) {
      await this.scope.sales.recordPosCredit(tx, { companyId: actor.companyId, customerId: c!.id, saleId: id, docNo, date: businessDate, termDays: c!.paymentTermDays, amount: pay.credit, branchId: t.branchId, salesmanId: c!.salesmanId });
    }
    await this.audit.record(tx, actor, { action: 'CREATE', entity: 'pos.sale', entityId: id, after: { docNo, total: totals.total, credit: pay.credit, customer: c?.code ?? null, offline: !!off } });
    return { id, total: totals.total };
  }

  /** POS-R17: price with the pack's snapshot; a different total keeps the register's lines (reported). */
  private async offlineLines(tx: Tx, actor: Actor, dto: SaleIn, off: OfflineSale, tax: { vatRate: string; pricesIncludeVat: boolean }): Promise<Priced[]> {
    const snap = await tx.posPriceSnapshot.findUnique({ where: { hash: off.snapshotHash } });
    if (!snap) throw new DomainError('POS_PACK_UNKNOWN', 'Versi harga paket offline tidak dikenal');
    const content = snap.content as unknown as { prices: Record<string, string>; promos: Promo[] };
    const ids = [...dto.lines.map((l) => l.productId), ...off.priced.map((l) => l.productId), ...bonusProductIds(content.promos)];
    const products = await this.scope.products.saleInfo(tx, actor.companyId, ids);
    const entry = (id: string) => {
      const p = products.get(id);
      return p ? { id: p.id, code: p.code, name: p.name, baseUom: p.baseUom, categoryId: p.categoryId, isActive: p.isActive, factors: Object.fromEntries(p.factors) } : undefined;
    };
    let server: Priced[] | null = null;
    try {
      server = priceLines(dto.lines, { product: entry, price: (pid, uom) => content.prices[`${pid}|${uom}`] ?? null, promos: content.promos });
    } catch {
      server = null; // e.g. a product deactivated since — the register's lines stand
    }
    const serverTotal = server ? receiptTotals(server.map((l) => l.amount), tax).total : null;
    if (server && serverTotal !== null && Money.of(serverTotal).minus(off.total).raw.abs().lessThanOrEqualTo(1)) return server;
    await off.onPriceDiff(off.total, serverTotal ?? '-');
    let k = 0;
    return off.priced.map((l, i) => {
      const p = entry(l.productId);
      if (!p) throw new DomainError('POS_PRODUCT_NOT_FOUND', 'Produk struk offline tidak ditemukan');
      const factor = l.uomCode === p.baseUom ? '1' : p.factors[l.uomCode];
      if (!factor) throw new DomainError('POS_UOM_INVALID', `${p.code} tidak punya satuan ${l.uomCode}`);
      const own = l.isBonus ? null : dto.lines[k++];
      return { key: i, productId: l.productId, code: p.code, name: p.name, uomCode: l.uomCode, factor, qty: Quantity.of(l.qty).toString(), listPrice: Money.of(l.listPrice).toString(), promoPct: Money.of(l.promoPct).toString(), discPct: Money.of(l.discPct).toString(), netPrice: l.netPrice, amount: Money.of(l.amount).round().toString(), isBonus: l.isBonus, promotion: null, promotionId: l.promotionId, overrideToken: own?.overrideToken ?? null };
    });
  }

  // ── Queries ──
  async get(actor: Actor, id: string): Promise<SaleDto> {
    const r = await this.prisma.posSale.findFirst({ where: { id, companyId: actor.companyId }, include: { lines: { orderBy: { lineNo: 'asc' } }, payments: true } });
    if (!r) throw new DomainError('POS_SALE_NOT_FOUND', 'Struk tidak ditemukan');
    if (!canAccessBranch(actor, r.branchId)) throw new DomainError('POS_BRANCH_FORBIDDEN', 'Anda tidak punya akses ke toko ini');
    return this.dto(this.prisma, actor, r);
  }

  /** A receipt by its number (returns at the register). */
  async byNumber(actor: Actor, terminalId: string | undefined, token: string | undefined, docNo: string): Promise<SaleDto> {
    const t = await this.scope.device(this.prisma, actor, terminalId, token);
    const r = await this.prisma.posSale.findFirst({ where: { companyId: actor.companyId, docNo: docNo.trim().toUpperCase() }, include: { lines: { orderBy: { lineNo: 'asc' } }, payments: true } });
    if (!r) throw new DomainError('POS_SALE_NOT_FOUND', `Struk ${docNo} tidak ditemukan`);
    if (r.branchId !== t.branchId) throw new DomainError('POS_SALE_OTHER_STORE', 'Struk dari toko lain — retur di toko tempat membeli');
    return this.dto(this.prisma, actor, r);
  }

  async list(actor: Actor, q: SaleListQuery): Promise<Paginated<SaleSummaryDto>> {
    const branches = await this.scope.storeBranchIds(this.prisma, actor, q.branchId);
    const where: Prisma.PosSaleWhereInput = {
      companyId: actor.companyId,
      branchId: { in: branches },
      ...(q.sessionId ? { sessionId: q.sessionId } : {}),
      ...(q.q ? { docNo: { contains: q.q.toUpperCase() } } : {}),
      ...(q.from || q.to ? { saleDate: { ...(q.from ? { gte: toDate(q.from) } : {}), ...(q.to ? { lte: toDate(q.to) } : {}) } } : {}),
    };
    const total = await this.prisma.posSale.count({ where });
    const rows = await this.prisma.posSale.findMany({ where, orderBy: { occurredAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { payments: { select: { method: true } } } });
    const terms = new Map((await this.prisma.posTerminal.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.terminalId))] } }, select: { id: true, code: true } })).map((x) => [x.id, x.code]));
    const names = await this.scope.names(this.prisma, actor.companyId, rows.map((r) => r.cashierId));
    const custs = await this.scope.partners.customers(this.prisma, actor.companyId, rows.map((r) => r.customerId).filter((x): x is string => !!x));
    return {
      data: rows.map((r) => ({ id: r.id, docNo: r.docNo, occurredAt: r.occurredAt.toISOString(), terminal: terms.get(r.terminalId) ?? '?', cashier: names.get(r.cashierId) ?? '?', customer: r.customerId ? custs.get(r.customerId)?.name ?? '?' : null, total: r.total.toFixed(2), methods: [...new Set(r.payments.map((p) => p.method as PaymentMethod))], creditAmount: r.creditAmount.toFixed(2), returnedAmount: r.returnedAmount.toFixed(2) })),
      meta: { page: q.page, pageSize: q.pageSize, total },
    };
  }

  async dto(db: Db, actor: Actor, r: SaleRow): Promise<SaleDto> {
    const t = await db.posTerminal.findUniqueOrThrow({ where: { id: r.terminalId } });
    const products = await this.scope.products.byIds(db, actor.companyId, r.lines.map((l) => l.productId));
    const promos = await db.promotion.findMany({ where: { id: { in: r.lines.map((l) => l.promotionId).filter((x): x is string => !!x) } }, select: { id: true, code: true, name: true } });
    const providers = new Map((await db.posPaymentProvider.findMany({ where: { id: { in: r.payments.map((p) => p.providerId).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    const vouchers = new Map((await db.posVoucher.findMany({ where: { id: { in: r.payments.map((p) => p.voucherId).filter((x): x is string => !!x) } }, select: { id: true, code: true } })).map((v) => [v.id, v.code]));
    const names = await this.scope.names(db, actor.companyId, [r.cashierId]);
    const c = r.customerId ? (await this.scope.partners.customers(db, actor.companyId, [r.customerId])).get(r.customerId) : undefined;
    const b = (await this.scope.org.branchContacts(db, actor.companyId, [r.branchId])).get(r.branchId);
    return {
      id: r.id,
      docNo: r.docNo,
      clientId: r.clientId,
      terminal: { id: t.id, code: t.code, name: t.name },
      branch: { id: r.branchId, code: b?.code ?? '?', name: b?.name ?? '?' },
      cashier: { id: r.cashierId, fullName: names.get(r.cashierId) ?? '?' },
      customer: c ? { id: c.id, code: c.code, name: c.name } : null,
      saleDate: dateOnly(r.saleDate),
      occurredAt: r.occurredAt.toISOString(),
      lines: r.lines.map((l, i) => {
        const p = products.get(l.productId);
        const pr = promos.find((x) => x.id === l.promotionId);
        return { id: l.id, lineNo: l.lineNo, key: i, productId: l.productId, code: p?.code ?? '?', name: p?.name ?? '?', uomCode: l.uomCode, factor: l.factor.toString(), qty: l.qty.toString(), listPrice: l.listPrice.toFixed(2), promoPct: l.promoPct.toFixed(2), discPct: l.discPct.toFixed(2), netPrice: l.netPrice.toFixed(4), amount: l.amount.toFixed(2), isBonus: l.isBonus, promotion: pr ? { code: pr.code, name: pr.name } : null, qtyReturned: l.qtyReturned.toString() };
      }),
      payments: r.payments.map((p) => ({ method: p.method as PaymentMethod, provider: p.providerId ? providers.get(p.providerId) ?? '?' : null, reference: p.reference, amount: p.amount.toFixed(2), voucherCode: p.voucherId ? vouchers.get(p.voucherId) ?? null : null })),
      grossAmount: r.grossAmount.toFixed(2),
      discountAmount: r.discountAmount.toFixed(2),
      subtotal: r.subtotal.toFixed(2),
      vatAmount: r.vatAmount.toFixed(2),
      vatRate: r.vatRate.toFixed(2),
      pricesIncludeVat: r.pricesIncludeVat,
      total: r.total.toFixed(2),
      paidAmount: r.paidAmount.toFixed(2),
      changeAmount: r.changeAmount.toFixed(2),
      creditAmount: r.creditAmount.toFixed(2),
      returnedAmount: r.returnedAmount.toFixed(2),
      receiptWidth: t.receiptWidth,
      store: await this.scope.storeInfo(db, actor.companyId, r.branchId),
    };
  }

  // ── Vouchers ──
  async voucher(actor: Actor, terminalId: string | undefined, token: string | undefined, code: string): Promise<VoucherDto> {
    await this.scope.device(this.prisma, actor, terminalId, token);
    const v = await this.prisma.posVoucher.findUnique({ where: { companyId_code: { companyId: actor.companyId, code: code.trim().toUpperCase() } } });
    if (!v) throw new DomainError('POS_VOUCHER_NOT_FOUND', `Voucher ${code} tidak ditemukan`);
    return (await this.voucherDtos(this.prisma, actor, [v]))[0]!;
  }

  async vouchers(actor: Actor, q: { branchId?: string; status?: string; page: number; pageSize: number }): Promise<Paginated<VoucherDto>> {
    const branches = await this.scope.storeBranchIds(this.prisma, actor, q.branchId);
    const where: Prisma.PosVoucherWhereInput = { companyId: actor.companyId, branchId: { in: branches }, ...(q.status ? { status: q.status } : {}) };
    const total = await this.prisma.posVoucher.count({ where });
    const rows = await this.prisma.posVoucher.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize });
    return { data: await this.voucherDtos(this.prisma, actor, rows), meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  private async voucherDtos(db: Db, actor: Actor, rows: Prisma.PosVoucherGetPayload<object>[]): Promise<VoucherDto[]> {
    const today = jakartaToday();
    const sources = new Map((await db.posReturn.findMany({ where: { id: { in: rows.map((r) => r.sourceId) } }, select: { id: true, docNo: true } })).map((x) => [x.id, x.docNo]));
    const branches = await this.scope.org.branchContacts(db, actor.companyId, rows.map((r) => r.branchId));
    return rows.map((v) => {
      const b = branches.get(v.branchId);
      const expired = v.status === 'ACTIVE' && dateOnly(v.expiresOn) < today;
      return { id: v.id, code: v.code, branch: { id: v.branchId, code: b?.code ?? '?', name: b?.name ?? '?' }, amount: v.amount.toFixed(2), balance: v.balance.toFixed(2), status: expired ? 'EXPIRED' : (v.status as VoucherDto['status']), expiresOn: dateOnly(v.expiresOn), sourceNo: sources.get(v.sourceId) ?? null, createdAt: v.createdAt.toISOString() };
    });
  }
}

const strip = (l: Priced): PricedLineDto => {
  const { factor: _f, promotionId: _p, overrideToken: _o, ...rest } = l;
  void _f;
  void _p;
  void _o;
  return rest;
};
