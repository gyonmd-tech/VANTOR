import { Injectable } from '@nestjs/common';
import { DomainError, Money } from '@sinergi/domain-kit';
import type { ProductDto, ProductListQuery } from '@sinergi/contracts';
import { Prisma, type Product as ProductRow } from '../../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../../platform/prisma/prisma.service.js';
import type { Product } from '../domain/product.js';

/** Whitelisted sort columns: user input never reaches ORDER BY directly (docs/foundation/08 §4). */
const SORTABLE = { code: 'code', name: 'name', category: 'category', retailPrice: 'retailPrice', createdAt: 'createdAt' } as const;

@Injectable()
export class ProductsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(companyId: string, q: ProductListQuery) {
    const where: Prisma.ProductWhereInput = {
      companyId,
      ...(q.isActive === undefined ? {} : { isActive: q.isActive }),
      ...(q.q
        ? {
            OR: [
              { code: { contains: q.q, mode: 'insensitive' } },
              { name: { contains: q.q, mode: 'insensitive' } },
              { barcode: { startsWith: q.q } },
            ],
          }
        : {}),
    };
    const desc = q.sort?.startsWith('-') ?? false;
    const key = (q.sort?.replace(/^-/, '') ?? 'code') as keyof typeof SORTABLE;
    const orderBy = { [SORTABLE[key] ?? 'code']: desc ? 'desc' : 'asc' } as Prisma.ProductOrderByWithRelationInput;

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({ where, orderBy: [orderBy, { id: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.product.count({ where }),
    ]);
    return { rows: rows.map(toDto), total };
  }

  async findDto(companyId: string, id: string): Promise<ProductDto | null> {
    const row = await this.prisma.product.findFirst({ where: { id, companyId } });
    return row ? toDto(row) : null;
  }

  /** Load for update with a row lock so concurrent edits serialize (version check still applies). */
  async getForUpdate(tx: Tx, companyId: string, id: string): Promise<Product> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM core.products WHERE id = ${id}::uuid AND company_id = ${companyId}::uuid FOR UPDATE`;
    if (locked.length === 0) throw new DomainError('CORE_PRODUCT_NOT_FOUND', 'Produk tidak ditemukan.');
    const row = await tx.product.findUniqueOrThrow({ where: { id } });
    return toDomain(row);
  }

  async insert(tx: Tx, p: Product, actorId: string): Promise<ProductDto> {
    try {
      const row = await tx.product.create({
        data: { ...toData(p), id: p.id, companyId: p.companyId, code: p.code, baseUom: p.baseUom, createdBy: actorId, updatedBy: actorId },
      });
      return toDto(row);
    } catch (e) {
      throw mapUniqueViolation(e);
    }
  }

  async update(tx: Tx, p: Product, actorId: string): Promise<ProductDto> {
    try {
      const row = await tx.product.update({
        where: { id: p.id },
        data: { ...toData(p), version: p.version, updatedBy: actorId, updatedAt: new Date() },
      });
      return toDto(row);
    } catch (e) {
      throw mapUniqueViolation(e);
    }
  }
}

function toData(p: Product) {
  return {
    name: p.name,
    category: p.category,
    barcode: p.barcode,
    retailPrice: new Prisma.Decimal(p.retailPrice.toString()),
    trackBatch: p.trackBatch,
    isActive: p.isActive,
  };
}

function toDomain(r: ProductRow): Product {
  return {
    id: r.id,
    companyId: r.companyId,
    code: r.code,
    name: r.name,
    category: r.category,
    baseUom: r.baseUom,
    barcode: r.barcode,
    retailPrice: Money.of(r.retailPrice.toFixed(2)),
    trackBatch: r.trackBatch,
    isActive: r.isActive,
    version: r.version,
  };
}

export function toDto(r: ProductRow): ProductDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    category: r.category,
    baseUom: r.baseUom as ProductDto['baseUom'],
    barcode: r.barcode,
    retailPrice: r.retailPrice.toFixed(2),
    trackBatch: r.trackBatch,
    isActive: r.isActive,
    version: r.version,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function mapUniqueViolation(e: unknown): unknown {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
    const target = JSON.stringify(e.meta ?? {});
    if (target.includes('barcode')) {
      return new DomainError('CORE_DUPLICATE_BARCODE', 'Barcode sudah dipakai produk lain.');
    }
    return new DomainError('CORE_DUPLICATE_PRODUCT_CODE', 'Kode produk sudah dipakai.');
  }
  return e;
}
