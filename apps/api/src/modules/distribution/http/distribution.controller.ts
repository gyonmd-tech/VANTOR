import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
import { z } from 'zod';
import {
  P,
  distListQuerySchema,
  distReportQuerySchema,
  pickListInputSchema,
  pickShortSchema,
  pickSwapSchema,
  stopCollectSchema,
  stopConfirmSchema,
  tripDepartSchema,
  tripExpenseSchema,
  tripInputSchema,
  tripReturnSchema,
  tripSettleSchema,
  type DistListQuery,
  type DistReportQuery,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../../platform/auth/actor.js';
import { PickListsService } from '../application/picklists.service.js';
import { TripsService, type Via } from '../application/trips.service.js';
import { DistributionReportsService } from '../application/reports.service.js';

const id = { schema: z.uuid('ID tidak valid') };
const list = { schema: distListQuerySchema };
const warehouseQuery = { schema: z.object({ warehouseId: z.uuid('Pilih gudang'), exceptTripId: z.uuid().optional() }) };
const versionQuery = { schema: z.object({ version: z.coerce.number().int().min(1) }) };
type Out<T extends z.ZodType> = z.output<T>;

/** Office side of distribution: pick lists, trips, settlement, reports (spec m6). */
@Controller('distribution')
export class DistributionController {
  constructor(
    private readonly picks: PickListsService,
    private readonly trips: TripsService,
    private readonly reports: DistributionReportsService,
  ) {}

  // ── Pick lists ──
  @Get('pickable-deliveries')
  @RequirePermission(P.picklist.manage)
  pickable(@CurrentActor() a: Actor, @Query(warehouseQuery) q: { warehouseId: string }) {
    return this.picks.pickable(a, q.warehouseId);
  }

  @Get('pick-lists')
  @RequirePermission(P.picklist.view)
  listPicks(@CurrentActor() a: Actor, @Query(list) q: DistListQuery) {
    return this.picks.list(a, q);
  }

  @Get('pick-lists/:id')
  @RequirePermission(P.picklist.view)
  getPick(@CurrentActor() a: Actor, @Param('id', id) pid: string) {
    return this.picks.get(a, pid);
  }

  @Post('pick-lists')
  @RequirePermission(P.picklist.manage)
  createPick(@CurrentActor() a: Actor, @Body({ schema: pickListInputSchema }) dto: Out<typeof pickListInputSchema>) {
    return this.picks.create(a, dto);
  }

  @Get('pick-lists/:id/lines/:lineId/alternatives')
  @RequirePermission(P.picklist.manage)
  alternatives(@CurrentActor() a: Actor, @Param('id', id) pid: string, @Param('lineId', id) lid: string) {
    return this.picks.alternatives(a, pid, lid);
  }

  @Post('pick-lists/:id/lines/:lineId/pick')
  @HttpCode(200)
  @RequirePermission(P.picklist.manage)
  pick(@CurrentActor() a: Actor, @Param('id', id) pid: string, @Param('lineId', id) lid: string) {
    return this.picks.pick(a, pid, lid);
  }

  @Post('pick-lists/:id/lines/:lineId/swap')
  @HttpCode(200)
  @RequirePermission(P.picklist.manage)
  swap(@CurrentActor() a: Actor, @Param('id', id) pid: string, @Param('lineId', id) lid: string, @Body({ schema: pickSwapSchema }) dto: Out<typeof pickSwapSchema>) {
    return this.picks.swap(a, pid, lid, dto);
  }

  @Post('pick-lists/:id/lines/:lineId/short')
  @HttpCode(200)
  @RequirePermission(P.picklist.manage)
  short(@CurrentActor() a: Actor, @Param('id', id) pid: string, @Param('lineId', id) lid: string, @Body({ schema: pickShortSchema }) dto: Out<typeof pickShortSchema>) {
    return this.picks.short(a, pid, lid, dto);
  }

  @Post('pick-lists/:id/cancel')
  @HttpCode(200)
  @RequirePermission(P.picklist.manage)
  cancelPick(@CurrentActor() a: Actor, @Param('id', id) pid: string) {
    return this.picks.cancel(a, pid);
  }

  // ── Trips ──
  @Get('trip-candidates')
  @RequirePermission(P.trip.manage)
  candidates(@CurrentActor() a: Actor, @Query(warehouseQuery) q: { warehouseId: string; exceptTripId?: string }) {
    return this.trips.candidates(a, q.warehouseId, q.exceptTripId);
  }

  @Get('cash-accounts')
  @RequirePermission(P.trip.view)
  cashAccounts(@CurrentActor() a: Actor) {
    return this.trips.cashAccounts(a);
  }

  @Get('trips')
  @RequirePermission(P.trip.view)
  listTrips(@CurrentActor() a: Actor, @Query(list) q: DistListQuery) {
    return this.trips.list(a, q);
  }

  @Get('trips/:id')
  @RequirePermission(P.trip.view)
  getTrip(@CurrentActor() a: Actor, @Param('id', id) tid: string) {
    return this.trips.get(a, tid);
  }

  @Post('trips')
  @RequirePermission(P.trip.manage)
  createTrip(@CurrentActor() a: Actor, @Body({ schema: tripInputSchema }) dto: Out<typeof tripInputSchema>) {
    return this.trips.create(a, dto);
  }

  @Put('trips/:id')
  @RequirePermission(P.trip.manage)
  updateTrip(@CurrentActor() a: Actor, @Param('id', id) tid: string, @Query(versionQuery) q: { version: number }, @Body({ schema: tripInputSchema }) dto: Out<typeof tripInputSchema>) {
    return this.trips.update(a, tid, q.version, dto);
  }

  @Post('trips/:id/cancel')
  @HttpCode(200)
  @RequirePermission(P.trip.manage)
  cancelTrip(@CurrentActor() a: Actor, @Param('id', id) tid: string) {
    return this.trips.cancel(a, tid);
  }

  @Post('trips/:id/depart')
  @HttpCode(200)
  @RequirePermission(P.trip.manage)
  depart(@CurrentActor() a: Actor, @Param('id', id) tid: string, @Body({ schema: tripDepartSchema }) dto: Out<typeof tripDepartSchema>) {
    return this.trips.depart(a, tid, dto, 'DISPATCHER');
  }

  @Post('trips/:id/return')
  @HttpCode(200)
  @RequirePermission(P.trip.manage)
  markReturned(@CurrentActor() a: Actor, @Param('id', id) tid: string, @Body({ schema: tripReturnSchema }) dto: Out<typeof tripReturnSchema>) {
    return this.trips.markReturned(a, tid, dto, 'DISPATCHER');
  }

  /** Q1 C: the Dispatcher confirms on behalf of the driver (recorded as `confirmed_via = DISPATCHER`). */
  @Post('trips/:id/stops/:stopId/confirm')
  @HttpCode(200)
  @RequirePermission(P.trip.manage)
  confirmStop(@CurrentActor() a: Actor, @Param('id', id) tid: string, @Param('stopId', id) sid: string, @Body({ schema: stopConfirmSchema }) dto: Out<typeof stopConfirmSchema>) {
    return this.trips.confirmStop(a, tid, sid, dto, 'DISPATCHER');
  }

  @Post('trips/:id/stops/:stopId/collect')
  @HttpCode(200)
  @RequirePermission(P.trip.manage)
  collect(@CurrentActor() a: Actor, @Param('id', id) tid: string, @Param('stopId', id) sid: string, @Body({ schema: stopCollectSchema }) dto: Out<typeof stopCollectSchema>) {
    return this.trips.collect(a, tid, sid, dto, 'DISPATCHER');
  }

  @Post('trips/:id/expenses')
  @HttpCode(200)
  @RequirePermission(P.trip.manage)
  addExpense(@CurrentActor() a: Actor, @Param('id', id) tid: string, @Body({ schema: tripExpenseSchema }) dto: Out<typeof tripExpenseSchema>) {
    return this.trips.addExpense(a, tid, dto, 'DISPATCHER');
  }

  @Post('trips/:id/settle')
  @HttpCode(200)
  @RequirePermission(P.trip.settle)
  settle(@CurrentActor() a: Actor, @Param('id', id) tid: string, @Body({ schema: tripSettleSchema }) dto: Out<typeof tripSettleSchema>) {
    return this.trips.settle(a, tid, dto);
  }

  @Get('attachments/:id')
  @RequirePermission(P.trip.view)
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, max-age=3600')
  async attachment(@CurrentActor() a: Actor, @Param('id', id) aid: string) {
    return file(await this.trips.attachment(a, aid, 'DISPATCHER'));
  }

  // ── Offline conflicts ("Perlu dicek", ADR-023) ──
  @Get('offline-conflicts')
  @RequirePermission(P.trip.manage)
  conflicts(@CurrentActor() a: Actor) {
    return this.trips.conflicts(a);
  }

  @Post('offline-conflicts/:id/resolve')
  @HttpCode(204)
  @RequirePermission(P.trip.manage)
  resolve(@CurrentActor() a: Actor, @Param('id', id) opId: string) {
    return this.trips.resolveConflict(a, opId);
  }

  // ── Reports ──
  @Get('summary')
  @RequirePermission(P.trip.view)
  summary(@CurrentActor() a: Actor) {
    return this.reports.summary(a);
  }

  @Get('reports/delivery-performance')
  @RequirePermission(P.distReport.view)
  performance(@CurrentActor() a: Actor, @Query({ schema: distReportQuerySchema }) q: DistReportQuery) {
    return this.reports.deliveryPerformance(a, q);
  }

  @Get('reports/fleet-utilization')
  @RequirePermission(P.distReport.view)
  fleet(@CurrentActor() a: Actor, @Query({ schema: distReportQuerySchema }) q: DistReportQuery) {
    return this.reports.fleetUtilization(a, q);
  }

  @Get('reports/expenses')
  @RequirePermission(P.distReport.view)
  expenses(@CurrentActor() a: Actor, @Query({ schema: distReportQuerySchema }) q: DistReportQuery) {
    return this.reports.expenses(a, q);
  }
}

/**
 * The driver's own page (/driver, Q1 C). Every route needs `distribution.trip.drive` AND the service
 * checks that the trip's driver is the employee behind this login (DST-R08).
 */
@Controller('driver')
export class DriverController {
  private readonly via: Via = 'DRIVER';
  constructor(private readonly trips: TripsService) {}

  @Get('trips')
  @RequirePermission(P.trip.drive)
  myTrips(@CurrentActor() a: Actor) {
    return this.trips.driverTrips(a);
  }

  @Get('trips/:id')
  @RequirePermission(P.trip.drive)
  getTrip(@CurrentActor() a: Actor, @Param('id', id) tid: string) {
    return this.trips.get(a, tid, this.via);
  }

  @Post('trips/:id/depart')
  @HttpCode(200)
  @RequirePermission(P.trip.drive)
  depart(@CurrentActor() a: Actor, @Param('id', id) tid: string, @Body({ schema: tripDepartSchema }) dto: Out<typeof tripDepartSchema>) {
    return this.trips.depart(a, tid, dto, this.via);
  }

  @Post('trips/:id/return')
  @HttpCode(200)
  @RequirePermission(P.trip.drive)
  markReturned(@CurrentActor() a: Actor, @Param('id', id) tid: string, @Body({ schema: tripReturnSchema }) dto: Out<typeof tripReturnSchema>) {
    return this.trips.markReturned(a, tid, dto, this.via);
  }

  @Post('trips/:id/stops/:stopId/confirm')
  @HttpCode(200)
  @RequirePermission(P.trip.drive)
  confirmStop(@CurrentActor() a: Actor, @Param('id', id) tid: string, @Param('stopId', id) sid: string, @Body({ schema: stopConfirmSchema }) dto: Out<typeof stopConfirmSchema>) {
    return this.trips.confirmStop(a, tid, sid, dto, this.via);
  }

  @Post('trips/:id/stops/:stopId/collect')
  @HttpCode(200)
  @RequirePermission(P.trip.drive)
  collect(@CurrentActor() a: Actor, @Param('id', id) tid: string, @Param('stopId', id) sid: string, @Body({ schema: stopCollectSchema }) dto: Out<typeof stopCollectSchema>) {
    return this.trips.collect(a, tid, sid, dto, this.via);
  }

  @Post('trips/:id/expenses')
  @HttpCode(200)
  @RequirePermission(P.trip.drive)
  addExpense(@CurrentActor() a: Actor, @Param('id', id) tid: string, @Body({ schema: tripExpenseSchema }) dto: Out<typeof tripExpenseSchema>) {
    return this.trips.addExpense(a, tid, dto, this.via);
  }

  @Get('attachments/:id')
  @RequirePermission(P.trip.drive)
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, max-age=3600')
  async attachment(@CurrentActor() a: Actor, @Param('id', id) aid: string) {
    return file(await this.trips.attachment(a, aid, this.via));
  }
}

const file = (f: { mime: string; data: Uint8Array }) => new StreamableFile(f.data, { type: f.mime, disposition: 'inline' });
