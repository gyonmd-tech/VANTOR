import { Injectable } from '@nestjs/common';
import { DomainError } from '@vantor/domain-kit';
import type { ProductDto, ProductListQuery } from '@vantor/contracts';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../../platform/prisma/prisma.service.js';
import type { Product } from '../domain/product.js';

type Db = Tx | PrismaService;

/** Whitelisted sort columns: user input never reaches ORDER BY directly (docs/foundation/08 §4). */
const SORTABLE = { code: 'code', name: 'name', createdAt: 'createdAt' } as const;

export const productInclude = {
  category: { select: { id: true, code: true, name: true } },
  brand: { select: { id: true, code: true, name: true } },
  uoms: { orderBy: { factorToBase: 'asc' } },
  barcodes: { orderBy: { code: 'asc' } },
} satisfies Prisma.ProductInclude;
export type ProductRow = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

@Injectable()
export class ProductsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(companyId: string, q: ProductListQuery) {
    const where: Prisma.ProductWhereInput = {
      companyId,
      ...(q.isActive === undefined ? {} : { isActive: q.isActive }),
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.q
        ? {
            OR: [
              { code: { contains: q.q, mode: 'insensitive' } },
              { name: { contains: q.q, mode: 'insensitive' } },
              { barcodes: { some: { code: { startsWith: q.q.toUpperCase() } } } },
            ],
          }
        : {}),
    };
    const desc = q.sort?.startsWith('-') ?? false;
    const key = (q.sort?.replace(/^-/, '') ?? 'code') as keyof typeof SORTABLE;
    const orderBy = { [SORTABLE[key] ?? 'code']: desc ? 'desc' : 'asc' } as Prisma.ProductOrderByWithRelationInput;

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({ where, include: productInclude, orderBy: [orderBy, { id: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.product.count({ where }),
    ]);
    return { rows, total };
  }

  find(db: Db, companyId: string, id: string): Promise<ProductRow | null> {
    return db.product.findFirst({ where: { id, companyId }, include: productInclude });
  }

  /** Load for update with a row lock so concurrent edits serialize (version check still applies). */
  async getForUpdate(tx: Tx, companyId: string, id: string): Promise<Product> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM core.products WHERE id = ${id}::uuid AND company_id = ${companyId}::uuid FOR UPDATE`;
    if (locked.length === 0) throw new DomainError('CORE_PRODUCT_NOT_FOUND', 'Produk tidak ditemukan.');
    const r = await tx.product.findUniqueOrThrow({ where: { id } });
    return {
      id: r.id,
      companyId: r.companyId,
      code: r.code,
      name: r.name,
      categoryId: r.categoryId,
      brandId: r.brandId,
      baseUom: r.baseUom,
      trackBatch: r.trackBatch,
      soldByWeight: r.soldByWeight,
      isActive: r.isActive,
      version: r.version,
    };
  }

  async insert(tx: Tx, p: Product, actorId: string): Promise<void> {
    try {
      await tx.product.create({
        data: {
          id: p.id,
          companyId: p.companyId,
          code: p.code,
          name: p.name,
          categoryId: p.categoryId,
          brandId: p.brandId,
          baseUom: p.baseUom,
          trackBatch: p.trackBatch,
          soldByWeight: p.soldByWeight,
          isActive: p.isActive,
          createdBy: actorId,
          updatedBy: actorId,
        },
      });
    } catch (e) {
      throw mapUniqueViolation(e);
    }
  }

  async update(tx: Tx, p: Product, actorId: string): Promise<void> {
    await tx.product.update({
      where: { id: p.id },
      data: {
        name: p.name,
        categoryId: p.categoryId,
        brandId: p.brandId,
        trackBatch: p.trackBatch,
        soldByWeight: p.soldByWeight,
        isActive: p.isActive,
        version: p.version,
        updatedBy: actorId,
        updatedAt: new Date(),
      },
    });
  }

  async assertCatalogRefs(db: Db, companyId: string, categoryId?: string, brandId?: string | null) {
    if (categoryId && !(await db.category.count({ where: { id: categoryId, companyId } }))) {
      throw new DomainError('CORE_CATEGORY_NOT_FOUND', 'Kategori tidak ditemukan.');
    }
    if (brandId && !(await db.brand.count({ where: { id: brandId, companyId } }))) {
      throw new DomainError('CORE_BRAND_NOT_FOUND', 'Merek tidak ditemukan.');
    }
  }
}

export function toDto(r: ProductRow, retailPrice: string | null): ProductDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    category: r.category,
    brand: r.brand,
    baseUom: r.baseUom,
    retailPrice,
    trackBatch: r.trackBatch,
    soldByWeight: r.soldByWeight,
    isActive: r.isActive,
    version: r.version,
    uoms: r.uoms.map((u) => ({
      id: u.id,
      uomCode: u.uomCode,
      factorToBase: u.factorToBase.toString(),
      isBase: u.isBase,
      isPurchaseDefault: u.isPurchaseDefault,
      isSalesDefault: u.isSalesDefault,
    })),
    barcodes: r.barcodes.map((b) => ({ id: b.id, code: b.code, uomCode: b.uomCode })),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export function mapUniqueViolation(e: unknown): unknown {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
    const target = JSON.stringify(e.meta ?? {});
    if (target.includes('barcode')) {
      return new DomainError('CORE_DUPLICATE_BARCODE', 'Barcode sudah dipakai produk lain.');
    }
    return new DomainError('CORE_DUPLICATE_PRODUCT_CODE', 'Kode produk sudah dipakai.');
  }
  return e;
}
