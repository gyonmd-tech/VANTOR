import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  createProductSchema,
  PRODUCT_PERMISSIONS,
  productListQuerySchema,
  updateProductSchema,
  type CreateProductDto,
  type Paginated,
  type ProductDto,
  type ProductListQuery,
  type UpdateProductDto,
} from '@sinergi/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../../../platform/auth/actor.js';
import { ProductsService } from '../application/products.service.js';

const idParam = { schema: z.uuid('ID tidak valid') };

@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @RequirePermission(PRODUCT_PERMISSIONS.view)
  list(
    @CurrentActor() actor: Actor,
    @Query({ schema: productListQuerySchema }) q: ProductListQuery,
  ): Promise<Paginated<ProductDto>> {
    return this.products.list(actor, q);
  }

  @Get(':id')
  @RequirePermission(PRODUCT_PERMISSIONS.view)
  get(@CurrentActor() actor: Actor, @Param('id', idParam) id: string): Promise<ProductDto> {
    return this.products.get(actor, id);
  }

  @Post()
  @RequirePermission(PRODUCT_PERMISSIONS.create)
  create(
    @CurrentActor() actor: Actor,
    @Body({ schema: createProductSchema }) dto: CreateProductDto,
  ): Promise<ProductDto> {
    return this.products.create(actor, dto);
  }

  @Patch(':id')
  @RequirePermission(PRODUCT_PERMISSIONS.update)
  update(
    @CurrentActor() actor: Actor,
    @Param('id', idParam) id: string,
    @Body({ schema: updateProductSchema }) dto: UpdateProductDto,
  ): Promise<ProductDto> {
    return this.products.update(actor, id, dto);
  }
}
