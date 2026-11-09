import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import type {
  BarcodeInputDto,
  CatalogItemDto,
  CatalogItemInputDto,
  CreateProductDto,
  Paginated,
  ProductDto,
  ProductListQuery,
  ProductUomInputDto,
  UpdateProductDto,
} from '@vantor/contracts';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../../platform/audit/audit.service.js';
import { OutboxService } from '../../../../platform/outbox/outbox.service.js';
import { makeEvent } from '../../../../platform/outbox/domain-event.js';
import type { Actor } from '../../../../platform/auth/actor.js';
import { PricingFacade, jakartaToday } from '../../pricing/public/pricing.facade.js';
import { createProduct, updateProduct, validateUoms, type Uom } from '../domain/product.js';
import { ProductsRepository, toDto, type ProductRow } from '../infrastructure/products.repository.js';
import { ProductEvents, type ProductEventPayload } from '../public/events.js';

const ENTITY = 'core.product';

/**
 * Reference implementation of the use case pattern (docs/foundation/07 §4):
 * authorize (guard) → transaction → load+lock → domain rule → persist → outbox event → audit.
 */
@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: ProductsRepository,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly pricing: PricingFacade,
  ) {}

  private async dtos(db: Tx | PrismaService, actor: Actor, rows: ProductRow[]): Promise<ProductDto[]> {
    const prices = await this.pricing.retailPrices(db, actor.companyId, rows);
    return rows.map((r) => toDto(r, prices.get(r.id) ?? null));
  }

  async list(actor: Actor, q: ProductListQuery): Promise<Paginated<ProductDto>> {
    const { rows, total } = await this.repo.list(actor.companyId, q);
    return { data: await this.dtos(this.prisma, actor, rows), meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  async get(actor: Actor, id: string, db: Tx | PrismaService = this.prisma): Promise<ProductDto> {
    const row = await this.repo.find(db, actor.companyId, id);
    if (!row) throw new DomainError('CORE_PRODUCT_NOT_FOUND', 'Produk tidak ditemukan.');
    return (await this.dtos(db, actor, [row]))[0]!;
  }

  create(actor: Actor, dto: CreateProductDto): Promise<ProductDto> {
    return this.prisma.tx(async (tx) => {
      await this.repo.assertCatalogRefs(tx, actor.companyId, dto.categoryId, dto.brandId);
      const product = createProduct(uuidv7(), actor.companyId, dto);
      await this.repo.insert(tx, product, actor.userId);
      await tx.productUom.create({
        data: { id: uuidv7(), productId: product.id, uomCode: product.baseUom, factorToBase: 1, isBase: true, isPurchaseDefault: true, isSalesDefault: true },
      });
      if (dto.barcode) await this.insertBarcode(tx, actor, product.id, { code: dto.barcode, uomCode: product.baseUom });
      if (dto.retailPrice !== null) {
        await this.pricing.setPrice(tx, {
          companyId: actor.companyId,
          priceListId: await this.pricing.priceListId(tx, actor.companyId, 'RETAIL'),
          productId: product.id,
          uomCode: product.baseUom,
          branchId: null,
          minQty: '1',
          price: dto.retailPrice,
          validFrom: jakartaToday(),
          actorId: actor.userId,
        });
      }
      const saved = await this.get(actor, product.id, tx);
      await this.outbox.add(
        tx,
        makeEvent<ProductEventPayload>(actor, {
          type: ProductEvents.Created,
          aggregate: { type: 'Product', id: saved.id },
          summary: { code: saved.code, retailPrice: saved.retailPrice },
          payload: { code: saved.code, name: saved.name, retailPrice: saved.retailPrice ?? '', isActive: true },
        }),
      );
      await this.audit.record(tx, actor, { action: 'CREATE', entity: ENTITY, entityId: saved.id, after: saved });
      return saved;
    });
  }

  update(actor: Actor, id: string, dto: UpdateProductDto): Promise<ProductDto> {
    return this.prisma.tx(async (tx) => {
      const current = await this.repo.getForUpdate(tx, actor.companyId, id);
      await this.repo.assertCatalogRefs(tx, actor.companyId, dto.categoryId, dto.brandId);
      const { next, changes } = updateProduct(current, dto);
      if (Object.keys(changes).length === 0) return this.get(actor, id, tx); // nothing changed
      await this.repo.update(tx, next, actor.userId);
      const saved = await this.get(actor, id, tx);
      await this.outbox.add(
        tx,
        makeEvent<ProductEventPayload>(actor, {
          type: ProductEvents.Updated,
          aggregate: { type: 'Product', id },
          summary: { code: saved.code, fields: Object.keys(changes).join(',') },
          payload: { code: saved.code, name: saved.name, retailPrice: saved.retailPrice ?? '', isActive: saved.isActive, changes },
        }),
      );
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: ENTITY, entityId: id, before: changes, after: saved });
      return saved;
    });
  }

  // ─── Units (CORE-R17) ─────────────────────────────────────────────────

  /** Replace the set of non-base units after validating the whole set. */
  private async saveUoms(tx: Tx, actor: Actor, productId: string, mutate: (uoms: Uom[]) => Uom[]) {
    const p = await this.repo.getForUpdate(tx, actor.companyId, productId);
    const rows = await tx.productUom.findMany({ where: { productId } });
    const current: Uom[] = rows.map((r) => ({
      uomCode: r.uomCode,
      factorToBase: r.factorToBase.toString(),
      isBase: r.isBase,
      isPurchaseDefault: r.isPurchaseDefault,
      isSalesDefault: r.isSalesDefault,
    }));
    const next = validateUoms(p.baseUom, mutate(current.map((u) => ({ ...u }))));
    const nextCodes = new Set(next.map((u) => u.uomCode));
    const removed = rows.filter((r) => !nextCodes.has(r.uomCode));
    if (removed.length) {
      const inUse = await tx.barcode.count({ where: { productId, uomCode: { in: removed.map((r) => r.uomCode) } } });
      if (inUse) throw new DomainError('CORE_UOM_IN_USE_CONFLICT', 'Satuan masih dipakai barcode. Hapus barcodenya dulu.');
      await tx.productUom.deleteMany({ where: { id: { in: removed.map((r) => r.id) } } });
    }
    for (const u of next) {
      await tx.productUom.upsert({
        where: { productId_uomCode: { productId, uomCode: u.uomCode } },
        create: { id: uuidv7(), productId, ...u, factorToBase: new Prisma.Decimal(u.factorToBase) },
        update: { factorToBase: new Prisma.Decimal(u.factorToBase), isPurchaseDefault: u.isPurchaseDefault, isSalesDefault: u.isSalesDefault },
      });
    }
    await this.audit.record(tx, actor, { action: 'UPDATE_UOMS', entity: ENTITY, entityId: productId, before: current, after: next });
  }

  setUom(actor: Actor, productId: string, dto: ProductUomInputDto) {
    return this.prisma.tx(async (tx) => {
      await this.saveUoms(tx, actor, productId, (uoms) => {
        const others = uoms.filter((u) => u.uomCode !== dto.uomCode);
        if (uoms.some((u) => u.uomCode === dto.uomCode && u.isBase)) {
          throw new DomainError('CORE_UOM_BASE_INVALID', 'Satuan dasar tidak bisa diubah.');
        }
        if (dto.isPurchaseDefault) for (const u of others) u.isPurchaseDefault = false;
        if (dto.isSalesDefault) for (const u of others) u.isSalesDefault = false;
        return [...others, { uomCode: dto.uomCode, factorToBase: dto.factorToBase, isBase: false, isPurchaseDefault: dto.isPurchaseDefault, isSalesDefault: dto.isSalesDefault }];
      });
      return this.get(actor, productId, tx);
    });
  }

  removeUom(actor: Actor, productId: string, uomCode: string) {
    return this.prisma.tx(async (tx) => {
      await this.saveUoms(tx, actor, productId, (uoms) => {
        const target = uoms.find((u) => u.uomCode === uomCode);
        if (!target) throw new DomainError('CORE_UOM_NOT_FOUND', `Satuan ${uomCode} tidak ada.`);
        if (target.isBase) throw new DomainError('CORE_UOM_BASE_INVALID', 'Satuan dasar tidak bisa dihapus.');
        return uoms.filter((u) => u.uomCode !== uomCode);
      });
      return this.get(actor, productId, tx);
    });
  }

  // ─── Barcodes (CORE-R18) ──────────────────────────────────────────────

  private async insertBarcode(tx: Tx, actor: Actor, productId: string, dto: BarcodeInputDto) {
    const uom = await tx.productUom.findUnique({ where: { productId_uomCode: { productId, uomCode: dto.uomCode } } });
    if (!uom) throw new DomainError('CORE_UOM_NOT_FOUND', `Satuan ${dto.uomCode} belum ada di produk ini.`);
    try {
      await tx.barcode.create({ data: { id: uuidv7(), companyId: actor.companyId, productId, uomCode: dto.uomCode, code: dto.code } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new DomainError('CORE_DUPLICATE_BARCODE', `Barcode ${dto.code} sudah dipakai produk lain.`);
      }
      throw e;
    }
  }

  addBarcode(actor: Actor, productId: string, dto: BarcodeInputDto) {
    return this.prisma.tx(async (tx) => {
      await this.repo.getForUpdate(tx, actor.companyId, productId);
      await this.insertBarcode(tx, actor, productId, dto);
      await this.audit.record(tx, actor, { action: 'ADD_BARCODE', entity: ENTITY, entityId: productId, after: dto });
      return this.get(actor, productId, tx);
    });
  }

  removeBarcode(actor: Actor, productId: string, barcodeId: string) {
    return this.prisma.tx(async (tx) => {
      const b = await tx.barcode.findFirst({ where: { id: barcodeId, productId, companyId: actor.companyId } });
      if (!b) throw new DomainError('CORE_BARCODE_NOT_FOUND', 'Barcode tidak ditemukan.');
      await tx.barcode.delete({ where: { id: barcodeId } });
      await this.audit.record(tx, actor, { action: 'REMOVE_BARCODE', entity: ENTITY, entityId: productId, before: { code: b.code, uomCode: b.uomCode } });
      return this.get(actor, productId, tx);
    });
  }

  // ─── Categories & brands ──────────────────────────────────────────────

  async listCatalog(actor: Actor, kind: 'category' | 'brand'): Promise<CatalogItemDto[]> {
    const args = { where: { companyId: actor.companyId }, orderBy: { name: 'asc' as const }, include: { _count: { select: { products: true } } } };
    const rows = kind === 'category' ? await this.prisma.category.findMany(args) : await this.prisma.brand.findMany(args);
    return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, isActive: r.isActive, productCount: r._count.products }));
  }

  saveCatalog(actor: Actor, kind: 'category' | 'brand', id: string | null, dto: CatalogItemInputDto) {
    return this.prisma.tx(async (tx) => {
      const delegate = (kind === 'category' ? tx.category : tx.brand) as unknown as {
        findFirst(a: object): Promise<{ id: string } | null>;
        create(a: object): Promise<{ id: string }>;
        update(a: object): Promise<{ id: string }>;
      };
      try {
        let row: { id: string };
        if (id) {
          const before = await delegate.findFirst({ where: { id, companyId: actor.companyId } });
          if (!before) throw new DomainError(`CORE_${kind.toUpperCase()}_NOT_FOUND`, 'Data tidak ditemukan.');
          row = await delegate.update({ where: { id }, data: dto });
          await this.audit.record(tx, actor, { action: 'UPDATE', entity: `core.${kind}`, entityId: id, before, after: dto });
        } else {
          row = await delegate.create({ data: { id: uuidv7(), companyId: actor.companyId, ...dto } });
          await this.audit.record(tx, actor, { action: 'CREATE', entity: `core.${kind}`, entityId: row.id, after: dto });
        }
        return { id: row.id };
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          throw new DomainError(`CORE_DUPLICATE_${kind.toUpperCase()}_CODE`, 'Kode sudah dipakai.');
        }
        throw e;
      }
    });
  }

}
