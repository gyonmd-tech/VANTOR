import { Module } from '@nestjs/common';
import { ProductsController } from './http/products.controller.js';
import { ProductsService } from './application/products.service.js';
import { ProductsRepository } from './infrastructure/products.repository.js';

@Module({
  controllers: [ProductsController],
  providers: [ProductsService, ProductsRepository],
})
export class ProductsModule {}
