import { Global, Module } from '@nestjs/common';
import { PosController, StoreController } from './http/pos.controller.js';
import { PosScope } from './application/support.js';
import { TerminalsService } from './application/terminals.service.js';
import { SessionsService } from './application/sessions.service.js';
import { PosSalesService } from './application/sales.service.js';
import { PosReturnsService } from './application/returns.service.js';
import { PosMoneyService } from './application/money.service.js';
import { PosReportsService } from './application/reports.service.js';
import { PosOfflineService } from './application/offline.service.js';
import { PosSyncService } from './application/sync.service.js';
import { PosIssuesService } from './application/issues.service.js';
import { PosControlsService } from './application/controls.service.js';
import { PosDisplayService } from './application/display.service.js';
import { PosFacade } from './public/pos.facade.js';

/** POS kasir (M7, PostgreSQL schema `pos`, ADR-025/026/027): register, drawer sessions, store money. */
@Global()
@Module({
  controllers: [PosController, StoreController],
  providers: [PosScope, TerminalsService, SessionsService, PosSalesService, PosReturnsService, PosMoneyService, PosReportsService, PosOfflineService, PosSyncService, PosIssuesService, PosControlsService, PosDisplayService, PosFacade],
  exports: [PosFacade],
})
export class PosModule {}
