import { Global, Module } from '@nestjs/common';
import { SalesAssistantTools } from './sales.tools.js';
import { SalesController } from './http/sales.controller.js';
import { SalesScope } from './application/support.js';
import { OrdersService } from './application/orders.service.js';
import { DeliveriesService } from './application/deliveries.service.js';
import { ReceivablesService } from './application/receivables.service.js';
import { SalesReturnsService } from './application/returns.service.js';
import { SalesReportsService } from './application/reports.service.js';
import { SalesApprovalHandler } from './application/approval.handler.js';
import { SalesFacade } from './public/sales.facade.js';

/** Sales wholesale + AR (M5, PostgreSQL schema `sales`, ADR-019/020/021). */
@Global()
@Module({
  controllers: [SalesController],
  providers: [SalesScope, OrdersService, DeliveriesService, ReceivablesService, SalesReturnsService, SalesReportsService, SalesApprovalHandler, SalesFacade, SalesAssistantTools],
  exports: [SalesFacade],
})
export class SalesModule {}
