import { Global, Module } from '@nestjs/common';
import { PurchasingAssistantTools } from './purchasing.tools.js';
import { PurchasingFacade } from './public/purchasing.facade.js';
import { PurchasingController } from './http/purchasing.controller.js';
import { PurchasingScope } from './application/support.js';
import { RequestsService } from './application/requests.service.js';
import { OrdersService } from './application/orders.service.js';
import { ReceiptsService } from './application/receipts.service.js';
import { ReturnsService } from './application/returns.service.js';
import { InvoicesService } from './application/invoices.service.js';
import { PurchasingReportsService } from './application/reports.service.js';
import { PurchasingApprovalHandler } from './application/approval.handler.js';

/** Purchasing module (M3, PostgreSQL schema `purchasing`). */
@Global()
@Module({
  controllers: [PurchasingController],
  providers: [PurchasingScope, RequestsService, OrdersService, ReceiptsService, ReturnsService, InvoicesService, PurchasingReportsService, PurchasingApprovalHandler, PurchasingFacade, PurchasingAssistantTools],
  exports: [PurchasingFacade],
})
export class PurchasingModule {}
