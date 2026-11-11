import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  P,
  arListQuerySchema,
  customerReceiptInputSchema,
  deliveryConfirmSchema,
  deliveryInputSchema,
  depositInputSchema,
  salesListQuerySchema,
  salesReportQuerySchema,
  salesReturnInputSchema,
  salesReturnReceiveSchema,
  soCloseSchema,
  soInputSchema,
  soVersionSchema,
  type ArListQuery,
  type SalesListQuery,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../../platform/auth/actor.js';
import { DomainError } from '@vantor/domain-kit';
import { OrdersService } from '../application/orders.service.js';
import { DeliveriesService } from '../application/deliveries.service.js';
import { ReceivablesService } from '../application/receivables.service.js';
import { SalesReturnsService } from '../application/returns.service.js';
import { SalesReportsService } from '../application/reports.service.js';

const id = { schema: z.uuid('ID tidak valid') };
const list = { schema: salesListQuerySchema };
type Out<T extends z.ZodType> = z.output<T>;
const versionQuery = { schema: z.object({ version: z.coerce.number().int().min(1) }) };
const isoDate = z.iso.date();

@Controller('sales')
export class SalesController {
  constructor(
    private readonly orders: OrdersService,
    private readonly deliveries: DeliveriesService,
    private readonly ar: ReceivablesService,
    private readonly returns: SalesReturnsService,
    private readonly reports: SalesReportsService,
  ) {}

  // ── Orders ──
  @Get('orders')
  @RequirePermission(P.salesOrder.view)
  listOrders(@CurrentActor() a: Actor, @Query(list) q: SalesListQuery) {
    return this.orders.list(a, q);
  }

  @Get('orders/:id')
  @RequirePermission(P.salesOrder.view)
  getOrder(@CurrentActor() a: Actor, @Param('id', id) oid: string) {
    return this.orders.get(a, oid);
  }

  @Post('orders/preview')
  @HttpCode(200)
  @RequirePermission(P.salesOrder.manage)
  preview(@CurrentActor() a: Actor, @Body({ schema: soInputSchema }) dto: Out<typeof soInputSchema>) {
    return this.orders.preview(a, dto);
  }

  @Post('orders')
  @RequirePermission(P.salesOrder.manage)
  createOrder(@CurrentActor() a: Actor, @Body({ schema: soInputSchema }) dto: Out<typeof soInputSchema>) {
    return this.orders.create(a, dto);
  }

  @Put('orders/:id')
  @RequirePermission(P.salesOrder.manage)
  updateOrder(@CurrentActor() a: Actor, @Param('id', id) oid: string, @Query(versionQuery) q: { version: number }, @Body({ schema: soInputSchema }) dto: Out<typeof soInputSchema>) {
    return this.orders.update(a, oid, q.version, dto);
  }

  @Post('orders/:id/submit')
  @HttpCode(200)
  @RequirePermission(P.salesOrder.manage)
  submit(@CurrentActor() a: Actor, @Param('id', id) oid: string, @Body({ schema: soVersionSchema }) dto: Out<typeof soVersionSchema>) {
    return this.orders.submit(a, oid, dto.version);
  }

  @Post('orders/:id/close')
  @HttpCode(200)
  @RequirePermission(P.salesOrder.manage)
  close(@CurrentActor() a: Actor, @Param('id', id) oid: string, @Body({ schema: soCloseSchema }) dto: Out<typeof soCloseSchema>) {
    return this.orders.close(a, oid, dto.version, dto.reason);
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  @RequirePermission(P.salesOrder.manage)
  cancel(@CurrentActor() a: Actor, @Param('id', id) oid: string, @Body({ schema: soVersionSchema }) dto: Out<typeof soVersionSchema>) {
    return this.orders.cancel(a, oid, dto.version);
  }

  // ── Deliveries ──
  @Get('deliveries')
  @RequirePermission(P.salesOrder.view)
  listDeliveries(@CurrentActor() a: Actor, @Query({ schema: salesListQuerySchema.extend({ orderId: z.uuid().optional() }) }) q: SalesListQuery & { orderId?: string }) {
    return this.deliveries.list(a, q);
  }

  @Get('deliveries/:id')
  @RequirePermission(P.salesOrder.view)
  getDelivery(@CurrentActor() a: Actor, @Param('id', id) did: string) {
    return this.deliveries.get(a, did);
  }

  @Post('deliveries')
  @RequirePermission(P.delivery.manage)
  createDelivery(@CurrentActor() a: Actor, @Body({ schema: deliveryInputSchema }) dto: Out<typeof deliveryInputSchema>) {
    return this.deliveries.create(a, dto);
  }

  @Post('deliveries/:id/depart')
  @HttpCode(200)
  @RequirePermission(P.delivery.manage)
  depart(@CurrentActor() a: Actor, @Param('id', id) did: string) {
    return this.deliveries.depart(a, did);
  }

  @Post('deliveries/:id/confirm')
  @HttpCode(200)
  @RequirePermission(P.delivery.manage)
  confirm(@CurrentActor() a: Actor, @Param('id', id) did: string, @Body({ schema: deliveryConfirmSchema }) dto: Out<typeof deliveryConfirmSchema>) {
    return this.deliveries.confirm(a, did, dto);
  }

  @Post('deliveries/:id/cancel')
  @HttpCode(200)
  @RequirePermission(P.delivery.manage)
  cancelDelivery(@CurrentActor() a: Actor, @Param('id', id) did: string) {
    return this.deliveries.cancel(a, did);
  }

  // ── Invoices & AR ──
  @Get('invoices')
  @RequirePermission(P.salesOrder.view)
  invoices(@CurrentActor() a: Actor, @Query(list) q: SalesListQuery) {
    return this.ar.invoices(a, q);
  }

  @Get('invoices/:id')
  @RequirePermission(P.salesOrder.view)
  invoice(@CurrentActor() a: Actor, @Param('id', id) iid: string) {
    return this.ar.invoice(a, iid);
  }

  @Get('ar')
  @RequirePermission(P.salesOrder.view)
  arList(@CurrentActor() a: Actor, @Query({ schema: arListQuerySchema }) q: ArListQuery) {
    return this.ar.arList(a, q);
  }

  @Get('ar/summary')
  @RequirePermission(P.salesOrder.view)
  arSummary(@CurrentActor() a: Actor) {
    return this.ar.arSummary(a);
  }

  @Get('ar/aging')
  @RequirePermission(P.ar.view)
  arAging(@CurrentActor() a: Actor) {
    return this.ar.arAging(a);
  }

  // ── Receipts & deposits ──
  @Get('receipts')
  @RequirePermission(P.salesOrder.view)
  receipts(
    @CurrentActor() a: Actor,
    @Query({ schema: salesListQuerySchema.extend({ method: z.string().max(10).optional(), giroOpen: z.enum(['true', 'false']).optional(), collectorId: z.uuid().optional(), undeposited: z.enum(['true', 'false']).optional() }) })
    q: SalesListQuery & { method?: string; giroOpen?: string; collectorId?: string; undeposited?: string },
  ) {
    return this.ar.receipts(a, { ...q, giroOpen: q.giroOpen === 'true', undeposited: q.undeposited === 'true' });
  }

  @Get('receipts/:id')
  @RequirePermission(P.salesOrder.view)
  receipt(@CurrentActor() a: Actor, @Param('id', id) rid: string) {
    return this.ar.receipt(a, rid);
  }

  /** Office receipt (finance). */
  @Post('receipts')
  @RequirePermission(P.customerReceipt.manage)
  record(@CurrentActor() a: Actor, @Body({ schema: customerReceiptInputSchema }) dto: Out<typeof customerReceiptInputSchema>) {
    return this.ar.record(a, dto, false);
  }

  /** Field collection by the salesman (ADR-020 §2). */
  @Post('collections')
  @RequirePermission(P.collect.field)
  collect(@CurrentActor() a: Actor, @Body({ schema: customerReceiptInputSchema }) dto: Out<typeof customerReceiptInputSchema>) {
    return this.ar.record(a, dto, true);
  }

  @Post('receipts/:id/clear-giro')
  @HttpCode(200)
  @RequirePermission(P.customerReceipt.manage)
  clearGiro(@CurrentActor() a: Actor, @Param('id', id) rid: string, @Body({ schema: z.object({ cashAccountId: z.uuid('Pilih rekening bank'), date: isoDate }) }) dto: { cashAccountId: string; date: string }) {
    return this.ar.clearGiro(a, rid, dto);
  }

  @Get('salesmen')
  @RequirePermission(P.salesOrder.view)
  salesmen(@CurrentActor() a: Actor) {
    return this.ar.salesmen(a);
  }

  @Get('collector-balances')
  @RequirePermission(P.salesOrder.view)
  balances(@CurrentActor() a: Actor) {
    return this.ar.collectorBalances(a);
  }

  @Get('deposits')
  @RequirePermission(P.salesOrder.view)
  deposits(@CurrentActor() a: Actor, @Query(list) q: SalesListQuery) {
    return this.ar.deposits(a, q);
  }

  @Post('deposits')
  @RequirePermission(P.customerReceipt.manage)
  deposit(@CurrentActor() a: Actor, @Body({ schema: depositInputSchema }) dto: Out<typeof depositInputSchema>) {
    return this.ar.deposit(a, dto);
  }

  // ── Returns ──
  @Get('returns')
  @RequirePermission(P.salesOrder.view)
  listReturns(@CurrentActor() a: Actor, @Query(list) q: SalesListQuery) {
    return this.returns.list(a, q);
  }

  @Get('returns/:id')
  @RequirePermission(P.salesOrder.view)
  getReturn(@CurrentActor() a: Actor, @Param('id', id) rid: string) {
    return this.returns.get(a, rid);
  }

  @Post('returns')
  @RequirePermission(P.salesReturn.manage)
  createReturn(@CurrentActor() a: Actor, @Body({ schema: salesReturnInputSchema }) dto: Out<typeof salesReturnInputSchema>) {
    return this.returns.create(a, dto);
  }

  /** Goods checked in at the warehouse (warehouse head / sales admin). */
  @Post('returns/:id/receive')
  @HttpCode(200)
  @RequirePermission(P.delivery.manage)
  receive(@CurrentActor() a: Actor, @Param('id', id) rid: string, @Body({ schema: salesReturnReceiveSchema }) dto: Out<typeof salesReturnReceiveSchema>) {
    return this.returns.receive(a, rid, dto);
  }

  // ── Reports ──
  @Get('summary')
  @RequirePermission(P.salesOrder.view)
  summary(@CurrentActor() a: Actor) {
    return this.reports.summary(a);
  }

  @Get('reports/sales')
  @RequirePermission(P.ar.view)
  report(@CurrentActor() a: Actor, @Query({ schema: salesReportQuerySchema }) q: Out<typeof salesReportQuerySchema>) {
    if (q.to < q.from) throw new DomainError('SAL_REPORT_RANGE', 'Tanggal sampai harus setelah dari');
    return this.reports.report(a, q);
  }
}
