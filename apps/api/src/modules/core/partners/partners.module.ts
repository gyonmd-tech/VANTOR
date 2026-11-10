import { Body, Controller, Get, Global, Module, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  addressInputSchema,
  P,
  partnerInputSchema,
  partnerListQuerySchema,
  type AddressInputDto,
  type PartnerInputDto,
  type PartnerListQuery,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../../platform/auth/actor.js';
import { PartnersService } from './application/partners.service.js';
import { AddressesImporter, PartnersImporter } from './application/partners.importers.js';
import { PartnersFacade } from './public/partners.facade.js';

const id = { schema: z.uuid('ID tidak valid') };
const versionQuery = { schema: z.object({ version: z.coerce.number().int().min(1).optional() }) };

@Controller('partners')
class PartnersController {
  constructor(private readonly partners: PartnersService) {}

  @Get()
  @RequirePermission(P.partner.view)
  list(@CurrentActor() a: Actor, @Query({ schema: partnerListQuerySchema }) q: PartnerListQuery) {
    return this.partners.list(a, q);
  }

  @Get(':id')
  @RequirePermission(P.partner.view)
  get(@CurrentActor() a: Actor, @Param('id', id) pid: string) {
    return this.partners.get(a, pid);
  }

  @Post()
  @RequirePermission(P.partner.manage)
  create(@CurrentActor() a: Actor, @Body({ schema: partnerInputSchema }) dto: PartnerInputDto) {
    return this.partners.save(a, null, dto);
  }

  @Put(':id')
  @RequirePermission(P.partner.manage)
  update(@CurrentActor() a: Actor, @Param('id', id) pid: string, @Query(versionQuery) q: { version?: number }, @Body({ schema: partnerInputSchema }) dto: PartnerInputDto) {
    return this.partners.save(a, pid, dto, q.version);
  }

  @Post(':id/addresses')
  @RequirePermission(P.partner.manage)
  addAddress(@CurrentActor() a: Actor, @Param('id', id) pid: string, @Body({ schema: addressInputSchema }) dto: AddressInputDto) {
    return this.partners.saveAddress(a, pid, null, dto);
  }

  @Patch(':id/addresses/:addressId')
  @RequirePermission(P.partner.manage)
  updateAddress(@CurrentActor() a: Actor, @Param('id', id) pid: string, @Param('addressId', id) aid: string, @Body({ schema: addressInputSchema }) dto: AddressInputDto) {
    return this.partners.saveAddress(a, pid, aid, dto);
  }
}

@Global()
@Module({
  controllers: [PartnersController],
  providers: [PartnersService, PartnersImporter, AddressesImporter, PartnersFacade],
  exports: [PartnersFacade],
})
export class PartnersModule {}
