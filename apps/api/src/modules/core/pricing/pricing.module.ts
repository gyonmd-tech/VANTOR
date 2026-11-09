import { Body, Controller, Delete, Get, Global, HttpCode, Module, Param, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  P,
  priceItemInputSchema,
  priceListQuerySchema,
  resolvePriceQuerySchema,
  type PriceItemInputDto,
  type PriceListQuery,
  type ResolvePriceQuery,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../../platform/auth/actor.js';
import { PricingService } from './application/pricing.service.js';
import { PricesImporter } from './application/prices.importer.js';
import { PricingFacade } from './public/pricing.facade.js';

const id = { schema: z.uuid('ID tidak valid') };

@Controller('pricing')
class PricingController {
  constructor(private readonly pricing: PricingService) {}

  @Get('lists')
  @RequirePermission(P.price.view)
  lists(@CurrentActor() a: Actor) {
    return this.pricing.lists(a);
  }

  @Get('prices')
  @RequirePermission(P.price.view)
  rows(@CurrentActor() a: Actor, @Query({ schema: priceListQuerySchema }) q: PriceListQuery) {
    return this.pricing.rows(a, q);
  }

  @Get('products/:id/history')
  @RequirePermission(P.price.view)
  history(@CurrentActor() a: Actor, @Param('id', id) productId: string) {
    return this.pricing.history(a, productId);
  }

  @Get('resolve')
  @RequirePermission(P.price.view)
  resolve(@CurrentActor() a: Actor, @Query({ schema: resolvePriceQuerySchema }) q: ResolvePriceQuery) {
    return this.pricing.resolve(a, q);
  }

  @Put('prices')
  @RequirePermission(P.price.manage)
  set(@CurrentActor() a: Actor, @Body({ schema: priceItemInputSchema }) dto: PriceItemInputDto) {
    return this.pricing.setPrice(a, dto);
  }

  @Delete('prices/:id')
  @HttpCode(204)
  @RequirePermission(P.price.manage)
  async remove(@CurrentActor() a: Actor, @Param('id', id) itemId: string) {
    await this.pricing.removeScheduled(a, itemId);
  }
}

@Global()
@Module({
  controllers: [PricingController],
  providers: [PricingService, PricingFacade, PricesImporter],
  exports: [PricingFacade],
})
export class PricingModule {}
