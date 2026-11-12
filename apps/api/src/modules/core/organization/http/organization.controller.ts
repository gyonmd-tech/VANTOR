import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  branchInputSchema,
  employeeInputSchema,
  vehicleInputSchema,
  locationInputSchema,
  P,
  warehouseInputSchema,
  type BranchInputDto,
  type LocationInputDto,
  type WarehouseInputDto,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../../../platform/auth/actor.js';
import { OrganizationService } from '../application/organization.service.js';
import { FleetService } from '../application/fleet.service.js';

const id = { schema: z.uuid('ID tidak valid') };

@Controller()
export class OrganizationController {
  constructor(
    private readonly org: OrganizationService,
    private readonly fleet: FleetService,
  ) {}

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

  // ── M6: fleet & crew ──
  @Get('vehicles')
  @RequirePermission(P.branch.view)
  listVehicles(@CurrentActor() a: Actor) {
    return this.fleet.listVehicles(a);
  }

  @Post('vehicles')
  @RequirePermission(P.vehicle.manage)
  createVehicle(@CurrentActor() a: Actor, @Body({ schema: vehicleInputSchema }) dto: z.output<typeof vehicleInputSchema>) {
    return this.fleet.saveVehicle(a, null, dto);
  }

  @Patch('vehicles/:id')
  @RequirePermission(P.vehicle.manage)
  updateVehicle(@CurrentActor() a: Actor, @Param('id', id) vid: string, @Body({ schema: vehicleInputSchema }) dto: z.output<typeof vehicleInputSchema>) {
    return this.fleet.saveVehicle(a, vid, dto);
  }

  @Get('employees')
  @RequirePermission(P.branch.view)
  listEmployees(@CurrentActor() a: Actor, @Query({ schema: z.object({ position: z.enum(['DRIVER', 'HELPER', 'OTHER']).optional() }) }) q: { position?: string }) {
    return this.fleet.listEmployees(a, q.position);
  }

  @Get('employees/driver-users')
  @RequirePermission(P.employee.manage)
  driverUsers(@CurrentActor() a: Actor) {
    return this.fleet.driverUsers(a);
  }

  @Post('employees')
  @RequirePermission(P.employee.manage)
  createEmployee(@CurrentActor() a: Actor, @Body({ schema: employeeInputSchema }) dto: z.output<typeof employeeInputSchema>) {
    return this.fleet.saveEmployee(a, null, dto);
  }

  @Patch('employees/:id')
  @RequirePermission(P.employee.manage)
  updateEmployee(@CurrentActor() a: Actor, @Param('id', id) eid: string, @Body({ schema: employeeInputSchema }) dto: z.output<typeof employeeInputSchema>) {
    return this.fleet.saveEmployee(a, eid, dto);
  }
}
