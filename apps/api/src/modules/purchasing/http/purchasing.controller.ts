import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  P,
  closeOrderSchema,
  fromRequestsSchema,
  invoiceInputSchema,
  lastPricesQuerySchema,
  orderInputSchema,
  purchasingListQuerySchema,
  receiptInputSchema,
  requestInputSchema,
  returnInputSchema,
  versionSchema,
  type CloseOrderDto,
  type FromRequestsDto,
  type InvoiceInputDto,
  type LastPricesQuery,
  type OrderInputDto,
  type PurchasingListQuery,
  type ReceiptInputDto,
  type RequestInputDto,
  type ReturnInputDto,
  type VersionDto,
} from '@vantor/contracts';
import { CurrentActor, RequirePermission, type Actor } from '../../../platform/auth/actor.js';
import { RequestsService } from '../application/requests.service.js';
import { OrdersService } from '../application/orders.service.js';
import { ReceiptsService } from '../application/receipts.service.js';
import { ReturnsService } from '../application/returns.service.js';
import { InvoicesService } from '../application/invoices.service.js';
import { PurchasingReportsService } from '../application/reports.service.js';

const id = { schema: z.uuid('ID tidak valid') };
const list = { schema: purchasingListQuerySchema };
const optUuid = z
  .union([z.uuid(), z.literal('')])
  .optional()
  .transform((v) => v || undefined);
const versionQuery = { schema: z.object({ version: z.coerce.number().int().min(1) }) };

@Controller('purchasing')
export class PurchasingController {
  constructor(
    private readonly requests: RequestsService,
    private readonly orders: OrdersService,
    private readonly receipts: ReceiptsService,
    private readonly returns: ReturnsService,
    private readonly invoices: InvoicesService,
    private readonly reports: PurchasingReportsService,
  ) {}

  // ── Requests ─────────────────────────────────────────────────────────────
  @Get('requests')
  @RequirePermission(P.purchaseOrder.view)
  listRequests(@CurrentActor() a: Actor, @Query(list) q: PurchasingListQuery) {
    return this.requests.list(a, q);
  }

  @Get('requests/open-lines')
  @RequirePermission(P.purchaseOrder.manage)
  openRequestLines(@CurrentActor() a: Actor, @Query({ schema: z.object({ warehouseId: optUuid }) }) q: { warehouseId?: string }) {
    return this.requests.openLines(a, q.warehouseId);
  }

  @Get('requests/:id')
  @RequirePermission(P.purchaseOrder.view)
  getRequest(@CurrentActor() a: Actor, @Param('id', id) rid: string) {
    return this.requests.get(a, rid);
  }

  @Post('requests')
  @RequirePermission(P.purchaseRequest.create)
  createRequest(@CurrentActor() a: Actor, @Body({ schema: requestInputSchema }) dto: RequestInputDto) {
    return this.requests.create(a, dto);
  }

  @Put('requests/:id')
  @RequirePermission(P.purchaseRequest.create)
  updateRequest(@CurrentActor() a: Actor, @Param('id', id) rid: string, @Query(versionQuery) q: { version: number }, @Body({ schema: requestInputSchema }) dto: RequestInputDto) {
    return this.requests.update(a, rid, q.version, dto);
  }

  @Post('requests/:id/submit')
  @HttpCode(200)
  @RequirePermission(P.purchaseRequest.create)
  submitRequest(@CurrentActor() a: Actor, @Param('id', id) rid: string, @Body({ schema: versionSchema }) dto: VersionDto) {
    return this.requests.submit(a, rid, dto.version);
  }

  @Post('requests/:id/cancel')
  @HttpCode(200)
  @RequirePermission(P.purchaseRequest.create)
  cancelRequest(@CurrentActor() a: Actor, @Param('id', id) rid: string, @Body({ schema: versionSchema }) dto: VersionDto) {
    return this.requests.cancel(a, rid, dto.version);
  }

  // ── Orders ───────────────────────────────────────────────────────────────
  @Get('orders')
  @RequirePermission(P.purchaseOrder.view)
  listOrders(@CurrentActor() a: Actor, @Query(list) q: PurchasingListQuery) {
    return this.orders.list(a, q);
  }

  @Get('orders/outstanding')
  @RequirePermission(P.purchaseOrder.view)
  outstanding(@CurrentActor() a: Actor, @Query({ schema: z.object({ warehouseId: optUuid, supplierId: optUuid }) }) q: { warehouseId?: string; supplierId?: string }) {
    return this.reports.outstanding(a, q);
  }

  @Get('last-prices')
  @RequirePermission(P.purchaseOrder.manage)
  lastPrices(@CurrentActor() a: Actor, @Query({ schema: lastPricesQuerySchema }) q: LastPricesQuery) {
    return this.orders.lastPrices(a, q.supplierId, q.productIds);
  }

  @Get('summary')
  @RequirePermission(P.purchaseOrder.view)
  summary(@CurrentActor() a: Actor) {
    return this.reports.summary(a);
  }

  @Get('orders/:id')
  @RequirePermission(P.purchaseOrder.view)
  getOrder(@CurrentActor() a: Actor, @Param('id', id) oid: string) {
    return this.orders.get(a, oid);
  }

  @Post('orders')
  @RequirePermission(P.purchaseOrder.manage)
  createOrder(@CurrentActor() a: Actor, @Body({ schema: orderInputSchema }) dto: OrderInputDto) {
    return this.orders.create(a, dto);
  }

  @Post('orders/from-requests')
  @RequirePermission(P.purchaseOrder.manage)
  fromRequests(@CurrentActor() a: Actor, @Body({ schema: fromRequestsSchema }) dto: FromRequestsDto) {
    return this.orders.fromRequests(a, dto);
  }

  @Put('orders/:id')
  @RequirePermission(P.purchaseOrder.manage)
  updateOrder(@CurrentActor() a: Actor, @Param('id', id) oid: string, @Query(versionQuery) q: { version: number }, @Body({ schema: orderInputSchema }) dto: OrderInputDto) {
    return this.orders.update(a, oid, q.version, dto);
  }

  @Post('orders/:id/submit')
  @HttpCode(200)
  @RequirePermission(P.purchaseOrder.manage)
  submitOrder(@CurrentActor() a: Actor, @Param('id', id) oid: string, @Body({ schema: versionSchema }) dto: VersionDto) {
    return this.orders.submit(a, oid, dto.version);
  }

  @Post('orders/:id/close')
  @HttpCode(200)
  @RequirePermission(P.purchaseOrder.manage)
  closeOrder(@CurrentActor() a: Actor, @Param('id', id) oid: string, @Body({ schema: closeOrderSchema }) dto: CloseOrderDto) {
    return this.orders.close(a, oid, dto);
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  @RequirePermission(P.purchaseOrder.manage)
  cancelOrder(@CurrentActor() a: Actor, @Param('id', id) oid: string, @Body({ schema: versionSchema }) dto: VersionDto) {
    return this.orders.cancel(a, oid, dto.version);
  }

  @Post('orders/:id/pickup')
  @HttpCode(200)
  @RequirePermission(P.purchaseOrder.manage)
  setPickup(@CurrentActor() a: Actor, @Param('id', id) oid: string, @Body({ schema: z.object({ pickup: z.boolean() }) }) dto: { pickup: boolean }) {
    return this.orders.setPickup(a, oid, dto.pickup);
  }

  // ── Receipts ─────────────────────────────────────────────────────────────
  @Get('receipts')
  @RequirePermission(P.purchaseOrder.view)
  listReceipts(@CurrentActor() a: Actor, @Query(list) q: PurchasingListQuery) {
    return this.receipts.list(a, q);
  }

  @Get('receipts/open-lines')
  @RequirePermission(P.purchaseOrder.view)
  openReceiptLines(@CurrentActor() a: Actor, @Query({ schema: z.object({ supplierId: z.uuid(), purpose: z.enum(['invoice', 'return']) }) }) q: { supplierId: string; purpose: 'invoice' | 'return' }) {
    return this.receipts.openLines(a, q.supplierId, q.purpose);
  }

  @Get('receipts/:id')
  @RequirePermission(P.purchaseOrder.view)
  getReceipt(@CurrentActor() a: Actor, @Param('id', id) rid: string) {
    return this.receipts.get(a, rid);
  }

  @Post('receipts')
  @RequirePermission(P.goodsReceipt.create)
  createReceipt(@CurrentActor() a: Actor, @Body({ schema: receiptInputSchema }) dto: ReceiptInputDto) {
    return this.receipts.create(a, dto);
  }

  // ── Returns ──────────────────────────────────────────────────────────────
  @Get('returns')
  @RequirePermission(P.purchaseOrder.view)
  listReturns(@CurrentActor() a: Actor, @Query(list) q: PurchasingListQuery) {
    return this.returns.list(a, q);
  }

  @Get('returns/:id')
  @RequirePermission(P.purchaseOrder.view)
  getReturn(@CurrentActor() a: Actor, @Param('id', id) rid: string) {
    return this.returns.get(a, rid);
  }

  @Post('returns')
  @RequirePermission(P.purchaseReturn.manage)
  createReturn(@CurrentActor() a: Actor, @Body({ schema: returnInputSchema }) dto: ReturnInputDto) {
    return this.returns.create(a, dto);
  }

  // ── Invoices ─────────────────────────────────────────────────────────────
  @Get('invoices')
  @RequirePermission(P.purchaseOrder.view)
  listInvoices(@CurrentActor() a: Actor, @Query(list) q: PurchasingListQuery) {
    return this.invoices.list(a, q);
  }

  @Get('invoices/:id')
  @RequirePermission(P.purchaseOrder.view)
  getInvoice(@CurrentActor() a: Actor, @Param('id', id) iid: string) {
    return this.invoices.get(a, iid);
  }

  @Post('invoices')
  @RequirePermission(P.supplierInvoice.manage)
  createInvoice(@CurrentActor() a: Actor, @Body({ schema: invoiceInputSchema }) dto: InvoiceInputDto) {
    return this.invoices.create(a, dto);
  }
}
