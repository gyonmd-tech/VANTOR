import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import {
  branchInputSchema,
  locationInputSchema,
  P,
  warehouseInputSchema,
  type BranchInputDto,
  type LocationInputDto,
  type WarehouseInputDto,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../../../platform/auth/actor.js';
import { OrganizationService } from '../application/organization.service.js';

const id = { schema: z.uuid('ID tidak valid') };

@Controller()
export class OrganizationController {
  constructor(private readonly org: OrganizationService) {}

  @Get('branches')
  @RequirePermission(P.branch.view)
  listBranches(@CurrentActor() a: Actor) {
    return this.org.listBranches(a);
  }

  @Post('branches')
  @RequirePermission(P.branch.manage)
  createBranch(@CurrentActor() a: Actor, @Body({ schema: branchInputSchema }) dto: BranchInputDto) {
    return this.org.createBranch(a, dto);
  }

  @Patch('branches/:id')
  @RequirePermission(P.branch.manage)
  updateBranch(@CurrentActor() a: Actor, @Param('id', id) branchId: string, @Body({ schema: branchInputSchema }) dto: BranchInputDto) {
    return this.org.updateBranch(a, branchId, dto);
  }

  @Post('warehouses')
  @RequirePermission(P.branch.manage)
  createWarehouse(@CurrentActor() a: Actor, @Body({ schema: warehouseInputSchema }) dto: WarehouseInputDto) {
    return this.org.createWarehouse(a, dto);
  }

  @Patch('warehouses/:id')
  @RequirePermission(P.branch.manage)
  updateWarehouse(@CurrentActor() a: Actor, @Param('id', id) wid: string, @Body({ schema: warehouseInputSchema }) dto: WarehouseInputDto) {
    return this.org.updateWarehouse(a, wid, dto);
  }

  @Get('warehouses/:id/locations')
  @RequirePermission(P.branch.view)
  listLocations(@CurrentActor() a: Actor, @Param('id', id) wid: string) {
    return this.org.listLocations(a, wid);
  }

  @Post('warehouses/:id/locations')
  @RequirePermission(P.branch.manage)
  createLocation(@CurrentActor() a: Actor, @Param('id', id) wid: string, @Body({ schema: locationInputSchema }) dto: LocationInputDto) {
    return this.org.createLocation(a, wid, dto);
  }

  @Patch('locations/:id')
  @RequirePermission(P.branch.manage)
  updateLocation(@CurrentActor() a: Actor, @Param('id', id) lid: string, @Body({ schema: locationInputSchema }) dto: LocationInputDto) {
    return this.org.updateLocation(a, lid, dto);
  }
}
