import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@sinergi/domain-kit';
import type { CreateProductDto, Paginated, ProductDto, ProductListQuery, UpdateProductDto } from '@sinergi/contracts';
import { PrismaService } from '../../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../../platform/audit/audit.service.js';
import { OutboxService } from '../../../../platform/outbox/outbox.service.js';
import { makeEvent } from '../../../../platform/outbox/domain-event.js';
import type { Actor } from '../../../../platform/auth/actor.js';
import { createProduct, updateProduct } from '../domain/product.js';
import { ProductsRepository } from '../infrastructure/products.repository.js';
import { ProductEvents, type ProductEventPayload } from '../public/events.js';

const ENTITY = 'core.product';

/**
 * Reference implementation of the use case pattern (docs/foundation/07 §4) that every module copies:
 * authorize (guard) → transaction → load+lock → domain rule → persist → outbox event → audit.
 */
@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: ProductsRepository,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: Actor, q: ProductListQuery): Promise<Paginated<ProductDto>> {
    const { rows, total } = await this.repo.list(actor.companyId, q);
    return { data: rows, meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  async get(actor: Actor, id: string): Promise<ProductDto> {
    const p = await this.repo.findDto(actor.companyId, id);
    if (!p) throw new DomainError('CORE_PRODUCT_NOT_FOUND', 'Produk tidak ditemukan.');
    return p;
  }

  create(actor: Actor, dto: CreateProductDto): Promise<ProductDto> {
    return this.prisma.tx(async (tx) => {
      const product = createProduct(uuidv7(), actor.companyId, dto);
      const saved = await this.repo.insert(tx, product, actor.userId);
      await this.outbox.add(
        tx,
        makeEvent<ProductEventPayload>(actor, {
          type: ProductEvents.Created,
          aggregate: { type: 'Product', id: saved.id },
          summary: { code: saved.code, retailPrice: saved.retailPrice },
          payload: { code: saved.code, name: saved.name, retailPrice: saved.retailPrice, isActive: true },
        }),
      );
      await this.audit.record(tx, actor, { action: 'CREATE', entity: ENTITY, entityId: saved.id, after: saved });
      return saved;
    });
  }

  update(actor: Actor, id: string, dto: UpdateProductDto): Promise<ProductDto> {
    return this.prisma.tx(async (tx) => {
      const current = await this.repo.getForUpdate(tx, actor.companyId, id);
      const { next, changes } = updateProduct(current, dto);
      if (Object.keys(changes).length === 0) {
        return (await this.repo.findDto(actor.companyId, id))!; // nothing changed: no event, no audit
      }
      const saved = await this.repo.update(tx, next, actor.userId);
      await this.outbox.add(
        tx,
        makeEvent<ProductEventPayload>(actor, {
          type: ProductEvents.Updated,
          aggregate: { type: 'Product', id },
          summary: { code: saved.code, fields: Object.keys(changes).join(',') },
          payload: { code: saved.code, name: saved.name, retailPrice: saved.retailPrice, isActive: saved.isActive, changes },
        }),
      );
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: ENTITY, entityId: id, before: changes, after: saved });
      return saved;
    });
  }
}
