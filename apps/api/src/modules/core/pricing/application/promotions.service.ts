import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import type { PromotionDto, PromotionInput } from '@vantor/contracts';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../../platform/audit/audit.service.js';
import type { Actor } from '../../../../platform/auth/actor.js';
import { ProductsFacade } from '../../products/public/products.facade.js';
import { promoSummary, type Promo } from '../domain/promo.js';

type Db = Tx | PrismaService;
type Row = Prisma.PromotionGetPayload<object>;
type Input = PromotionInput & { kind: 'BONUS' | 'DISCOUNT'; validFrom: string; validTo: string; isActive: boolean };
const d = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (x: Date) => x.toISOString().slice(0, 10);

export const toPromo = (r: Row): Promo => ({
  id: r.id,
  code: r.code,
  name: r.name,
  kind: r.kind as Promo['kind'],
  productId: r.productId,
  categoryId: r.categoryId,
  buyQty: r.buyQty.toString(),
  buyUom: r.buyUom,
  freeProductId: r.freeProductId,
  freeQty: r.freeQty.toString(),
  freeUom: r.freeUom,
  discountPct: r.discountPct.toString(),
  minQty: r.minQty.toString(),
});

/** Promotion master (ADR-021), managed by the sales manager. */
@Injectable()
export class PromotionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly products: ProductsFacade,
  ) {}

  async list(actor: Actor, db: Db = this.prisma): Promise<PromotionDto[]> {
    const rows = await db.promotion.findMany({ where: { companyId: actor.companyId }, orderBy: [{ isActive: 'desc' }, { validTo: 'desc' }, { code: 'asc' }] });
    const prods = await this.products.byIds(db, actor.companyId, rows.flatMap((r) => [r.productId, r.freeProductId]).filter((x): x is string => !!x));
    const cats = await this.products.categories(db, actor.companyId, rows.map((r) => r.categoryId).filter((x): x is string => !!x));
    const lists = await db.priceList.findMany({ where: { companyId: actor.companyId }, select: { id: true, code: true, name: true } });
    const ref = (m: Map<string, { id: string; code: string; name: string }>, id: string | null) => (id && m.get(id) ? { id, code: m.get(id)!.code, name: m.get(id)!.name } : null);
    return rows.map((r) => {
      const product = ref(prods, r.productId);
      const freeProduct = ref(prods, r.freeProductId);
      const category = ref(cats, r.categoryId);
      return {
        id: r.id,
        code: r.code,
        name: r.name,
        kind: r.kind as PromotionDto['kind'],
        priceList: lists.find((l) => l.id === r.priceListId) ?? null,
        product,
        category,
        buyQty: r.buyQty.toString(),
        buyUom: r.buyUom,
        freeProduct,
        freeQty: r.freeQty.toString(),
        freeUom: r.freeUom,
        discountPct: r.discountPct.toString(),
        minQty: r.minQty.toString(),
        validFrom: iso(r.validFrom),
        validTo: iso(r.validTo),
        isActive: r.isActive,
        summary: promoSummary(toPromo(r), { product: product?.name, freeProduct: freeProduct?.name, category: category?.name }),
      };
    });
  }

  private async check(db: Db, actor: Actor, dto: Input): Promise<void> {
    const ids = [dto.productId, dto.freeProductId].filter((x): x is string => !!x);
    const prods = await this.products.stockInfo(db, actor.companyId, ids);
    for (const id of ids) if (!prods.get(id)) throw new DomainError('CORE_PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
    const has = (id: string | null | undefined, uom: string | null | undefined) => !id || !uom || prods.get(id)!.factors.has(uom) || prods.get(id)!.baseUom === uom;
    if (!has(dto.productId, dto.buyUom)) throw new DomainError('CORE_PROMO_INVALID', `Produk tidak punya satuan ${dto.buyUom}`);
    if (!has(dto.freeProductId ?? dto.productId, dto.freeUom)) throw new DomainError('CORE_PROMO_INVALID', `Produk gratis tidak punya satuan ${dto.freeUom}`);
    if (dto.categoryId && !(await this.products.categories(db, actor.companyId, [dto.categoryId])).size) throw new DomainError('CORE_CATEGORY_NOT_FOUND', 'Kategori tidak ditemukan');
  }

  private data(dto: Input) {
    const bonus = dto.kind === 'BONUS';
    return {
      code: dto.code,
      name: dto.name,
      kind: dto.kind,
      priceListId: dto.priceListId ?? null,
      productId: dto.productId ?? null,
      categoryId: bonus ? null : (dto.categoryId ?? null),
      buyQty: bonus ? String(dto.buyQty) : '0',
      buyUom: dto.buyUom ?? null,
      freeProductId: bonus ? (dto.freeProductId ?? null) : null,
      freeQty: bonus ? String(dto.freeQty) : '0',
      freeUom: bonus ? (dto.freeUom ?? dto.buyUom ?? null) : null,
      discountPct: bonus ? '0' : String(dto.discountPct),
      minQty: bonus ? '0' : String(dto.minQty ?? '0'),
      validFrom: d(dto.validFrom),
      validTo: d(dto.validTo),
      isActive: dto.isActive,
    };
  }

  create(actor: Actor, dto: Input): Promise<PromotionDto> {
    return this.prisma.tx(async (tx) => {
      if (await tx.promotion.findUnique({ where: { companyId_code: { companyId: actor.companyId, code: dto.code } } })) throw new DomainError('CORE_DUPLICATE_PROMO_CODE', `Kode ${dto.code} sudah dipakai`);
      await this.check(tx, actor, dto);
      const id = uuidv7();
      await tx.promotion.create({ data: { id, companyId: actor.companyId, createdBy: actor.userId, ...this.data(dto) } });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'core.promotion', entityId: id, after: { code: dto.code } });
      return (await this.list(actor, tx)).find((p) => p.id === id)!;
    });
  }

  update(actor: Actor, id: string, dto: Input): Promise<PromotionDto> {
    return this.prisma.tx(async (tx) => {
      const cur = await tx.promotion.findFirst({ where: { id, companyId: actor.companyId } });
      if (!cur) throw new DomainError('CORE_PROMO_NOT_FOUND', 'Promo tidak ditemukan');
      await this.check(tx, actor, dto);
      await tx.promotion.update({ where: { id }, data: { ...this.data(dto), code: cur.code } });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'core.promotion', entityId: id, after: { code: cur.code, isActive: dto.isActive } });
      return (await this.list(actor, tx)).find((p) => p.id === id)!;
    });
  }
}
