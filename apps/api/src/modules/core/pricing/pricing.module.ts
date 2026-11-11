import { Body, Controller, Delete, Get, Global, HttpCode, Module, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  P,
  priceItemInputSchema,
  promotionInputSchema,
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
import { PromotionsService } from './application/promotions.service.js';

const id = { schema: z.uuid('ID tidak valid') };

@Controller('pricing')
class PricingController {
  constructor(
    private readonly pricing: PricingService,
    private readonly promos: PromotionsService,
  ) {}

  /** Promotions are visible to everyone who sells (price viewers); only the sales manager edits them. */
  @Get('promotions')
  @RequirePermission(P.price.view)
  promotions(@CurrentActor() a: Actor) {
    return this.promos.list(a);
  }

  @Post('promotions')
  @RequirePermission(P.promo.manage)
  createPromotion(@CurrentActor() a: Actor, @Body({ schema: promotionInputSchema }) dto: z.output<typeof promotionInputSchema>) {
    return this.promos.create(a, dto);
  }

  @Put('promotions/:id')
  @RequirePermission(P.promo.manage)
  updatePromotion(@CurrentActor() a: Actor, @Param('id', id) pid: string, @Body({ schema: promotionInputSchema }) dto: z.output<typeof promotionInputSchema>) {
    return this.promos.update(a, pid, dto);
  }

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
  providers: [PricingService, PricingFacade, PricesImporter, PromotionsService],
  exports: [PricingFacade],
})
export class PricingModule {}
