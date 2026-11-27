import { Global, Module } from '@nestjs/common';
import { AccountingController } from './http/accounting.controller.js';
import { AccountingFacade } from './public/accounting.facade.js';
import { AccountingScope } from './application/support.js';
import { LedgerService } from './application/ledger.service.js';
import { EventPoster } from './application/event-poster.js';
import { AccountingEventHandler } from './application/event.handler.js';
import { ReplayService } from './application/replay.service.js';
import { PeriodsService } from './application/periods.service.js';
import { PaymentsService } from './application/payments.service.js';
import { CashService } from './application/cash.service.js';
import { JournalsService } from './application/journals.service.js';
import { CoaService } from './application/coa.service.js';
import { AccountingReportsService } from './application/reports.service.js';
import { AccountingApprovalHandler } from './application/approval.handler.js';
import { CoaSyncService } from './application/coa-sync.js';

/** Accounting module (M4, PostgreSQL schema `accounting`, ADR-017/018). */
@Global()
@Module({
  controllers: [AccountingController],
  providers: [
    AccountingFacade,
    AccountingScope,
    LedgerService,
    EventPoster,
    AccountingEventHandler,
    ReplayService,
    PeriodsService,
    PaymentsService,
    CashService,
    JournalsService,
    CoaService,
    AccountingReportsService,
    AccountingApprovalHandler,
    CoaSyncService,
  ],
  exports: [AccountingFacade, ReplayService],
})
export class AccountingModule {}
