import { Global, Module } from '@nestjs/common';
import { ProductsController } from './http/products.controller.js';
import { ProductsService } from './application/products.service.js';
import { ProductsRepository } from './infrastructure/products.repository.js';
import { ProductsFacade } from './public/products.facade.js';
import { ProductsImporter } from './application/products.importer.js';

@Global()
@Module({
  controllers: [ProductsController],
  providers: [ProductsService, ProductsRepository, ProductsFacade, ProductsImporter],
  exports: [ProductsFacade],
})
export class ProductsModule {}
