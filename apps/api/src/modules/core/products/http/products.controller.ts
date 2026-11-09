import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  barcodeInputSchema,
  catalogItemInputSchema,
  createProductSchema,
  P,
  PRODUCT_PERMISSIONS,
  productListQuerySchema,
  productUomInputSchema,
  uomCodeSchema,
  updateProductSchema,
  type BarcodeInputDto,
  type CatalogItemInputDto,
  type CreateProductDto,
  type Paginated,
  type ProductDto,
  type ProductListQuery,
  type ProductUomInputDto,
  type UpdateProductDto,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../../../platform/auth/actor.js';
import { ProductsService } from '../application/products.service.js';

const idParam = { schema: z.uuid('ID tidak valid') };
const kindParam = { schema: z.enum(['categories', 'brands']) };

@Controller()
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get('products')
  @RequirePermission(PRODUCT_PERMISSIONS.view)
  list(@CurrentActor() actor: Actor, @Query({ schema: productListQuerySchema }) q: ProductListQuery): Promise<Paginated<ProductDto>> {
    return this.products.list(actor, q);
  }

  @Get('products/:id')
  @RequirePermission(PRODUCT_PERMISSIONS.view)
  get(@CurrentActor() actor: Actor, @Param('id', idParam) id: string): Promise<ProductDto> {
    return this.products.get(actor, id);
  }

  @Post('products')
  @RequirePermission(PRODUCT_PERMISSIONS.create)
  create(@CurrentActor() actor: Actor, @Body({ schema: createProductSchema }) dto: CreateProductDto): Promise<ProductDto> {
    return this.products.create(actor, dto);
  }

  @Patch('products/:id')
  @RequirePermission(PRODUCT_PERMISSIONS.update)
  update(@CurrentActor() actor: Actor, @Param('id', idParam) id: string, @Body({ schema: updateProductSchema }) dto: UpdateProductDto): Promise<ProductDto> {
    return this.products.update(actor, id, dto);
  }

  @Put('products/:id/uoms')
  @RequirePermission(PRODUCT_PERMISSIONS.update)
  setUom(@CurrentActor() actor: Actor, @Param('id', idParam) id: string, @Body({ schema: productUomInputSchema }) dto: ProductUomInputDto) {
    return this.products.setUom(actor, id, dto);
  }

  @Delete('products/:id/uoms/:uom')
  @RequirePermission(PRODUCT_PERMISSIONS.update)
  removeUom(@CurrentActor() actor: Actor, @Param('id', idParam) id: string, @Param('uom', { schema: uomCodeSchema }) uom: string) {
    return this.products.removeUom(actor, id, uom);
  }

  @Post('products/:id/barcodes')
  @RequirePermission(PRODUCT_PERMISSIONS.update)
  addBarcode(@CurrentActor() actor: Actor, @Param('id', idParam) id: string, @Body({ schema: barcodeInputSchema }) dto: BarcodeInputDto) {
    return this.products.addBarcode(actor, id, dto);
  }

  @Delete('products/:id/barcodes/:barcodeId')
  @RequirePermission(PRODUCT_PERMISSIONS.update)
  removeBarcode(@CurrentActor() actor: Actor, @Param('id', idParam) id: string, @Param('barcodeId', idParam) barcodeId: string) {
    return this.products.removeBarcode(actor, id, barcodeId);
  }

  // Categories & brands share one shape: /catalog/categories, /catalog/brands
  @Get('catalog/:kind')
  @RequirePermission(PRODUCT_PERMISSIONS.view)
  listCatalog(@CurrentActor() actor: Actor, @Param('kind', kindParam) kind: 'categories' | 'brands') {
    return this.products.listCatalog(actor, kind === 'categories' ? 'category' : 'brand');
  }

  @Post('catalog/:kind')
  @RequirePermission(P.category.manage)
  createCatalog(@CurrentActor() actor: Actor, @Param('kind', kindParam) kind: 'categories' | 'brands', @Body({ schema: catalogItemInputSchema }) dto: CatalogItemInputDto) {
    return this.products.saveCatalog(actor, kind === 'categories' ? 'category' : 'brand', null, dto);
  }

  @Patch('catalog/:kind/:id')
  @RequirePermission(P.category.manage)
  updateCatalog(
    @CurrentActor() actor: Actor,
    @Param('kind', kindParam) kind: 'categories' | 'brands',
    @Param('id', idParam) id: string,
    @Body({ schema: catalogItemInputSchema }) dto: CatalogItemInputDto,
  ) {
    return this.products.saveCatalog(actor, kind === 'categories' ? 'category' : 'brand', id, dto);
  }
}
