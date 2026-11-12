import { Global, Module } from '@nestjs/common';
import { OrganizationController } from './http/organization.controller.js';
import { OrganizationService } from './application/organization.service.js';
import { OrganizationFacade } from './public/organization.facade.js';
import { FleetService } from './application/fleet.service.js';

/** Global so other core modules can inject OrganizationFacade (public API only). */
@Global()
@Module({
  controllers: [OrganizationController],
  providers: [OrganizationService, FleetService, OrganizationFacade],
  exports: [OrganizationFacade],
})
export class OrganizationModule {}
