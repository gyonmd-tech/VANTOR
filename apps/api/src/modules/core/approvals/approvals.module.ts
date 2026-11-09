import { Global, Module } from '@nestjs/common';
import { ApprovalsController } from './http/approvals.controller.js';
import { ApprovalsService } from './application/approvals.service.js';
import { ApprovalFacade } from './public/approval.facade.js';

/** Global so business modules (Purchasing, Sales, ...) can inject ApprovalFacade. */
@Global()
@Module({
  controllers: [ApprovalsController],
  providers: [ApprovalsService, ApprovalFacade],
  exports: [ApprovalFacade],
})
export class ApprovalsModule {}
