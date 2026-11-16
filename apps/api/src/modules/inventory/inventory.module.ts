import { Global, Module } from '@nestjs/common';
import { InventoryAssistantTools } from './inventory.tools.js';
import { InventoryController } from './http/inventory.controller.js';
import { StockEngine } from './application/stock-engine.js';
import { InventoryScope } from './application/support.js';
import { AdjustmentsService } from './application/adjustments.service.js';
import { AdjustmentApprovalHandler } from './application/approval.handler.js';
import { TransfersService } from './application/transfers.service.js';
import { CountsService } from './application/counts.service.js';
import { StockQueriesService } from './application/stock-queries.service.js';
import { SummaryService } from './application/summary.service.js';
import { StocksImporter } from './application/stocks.importer.js';
import { ReorderImporter } from './application/reorder.importer.js';
import { InventoryFacade } from './public/inventory.facade.js';
import { ProposalsService } from './application/proposals.service.js';

/** Inventory module (M2, PostgreSQL schema `inventory`). Other modules use only InventoryFacade. */
@Global()
@Module({
  controllers: [InventoryController],
  providers: [
    ProposalsService,
    StockEngine,
    InventoryScope,
    AdjustmentsService,
    AdjustmentApprovalHandler,
    TransfersService,
    CountsService,
    StockQueriesService,
    InventoryAssistantTools,
    SummaryService,
    StocksImporter,
    ReorderImporter,
    InventoryFacade,
  ],
  exports: [InventoryFacade],
})
export class InventoryModule {}
