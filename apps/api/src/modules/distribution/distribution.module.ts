import { Global, Module } from '@nestjs/common';
import { DistributionAssistantTools } from './distribution.tools.js';
import { DistributionController, DriverController } from './http/distribution.controller.js';
import { DistributionScope } from './application/support.js';
import { PickListsService } from './application/picklists.service.js';
import { TripViewService } from './application/trip-view.service.js';
import { TripsService } from './application/trips.service.js';
import { DistributionReportsService } from './application/reports.service.js';
import { DistributionApprovalHandler } from './application/approval.handler.js';
import { DistributionFacade } from './public/distribution.facade.js';

/** Distribution (M6, PostgreSQL schema `distribution`, ADR-022/023/024): pick lists, trips, /driver. */
@Global()
@Module({
  controllers: [DistributionController, DriverController],
  providers: [DistributionScope, PickListsService, TripViewService, TripsService, DistributionReportsService, DistributionApprovalHandler, DistributionFacade, DistributionAssistantTools],
  exports: [DistributionFacade],
})
export class DistributionModule {}
