import { Global, Module } from '@nestjs/common';
import { PayrollController } from './payroll.controller.js';
import { PayrollCrypto } from './crypto.js';
import { PayrollSetupService } from './setup.js';
import { PayrollSettingsService } from './settings.service.js';
import { PayrollRunsService } from './runs.service.js';
import { PayrollPaymentsService } from './payments.service.js';
import { PayrollApprovalHandler } from './approval.handler.js';
import { PayrollSlipsService } from './slips.service.js';
import { AbsensiSlipsController, PayrollSlipPinsController } from './slips.controller.js';
import { PayrollAssistantTools } from './payroll.tools.js';
import { PayrollLoansService } from './loans.service.js';
import { PayrollIrregularService } from './irregular.service.js';
import { AbsensiLoansController, PayrollLoansController } from './loans.controller.js';
import { PayrollTaxService } from './tax.service.js';
import { PayrollReportsService } from './reports.service.js';
import { AbsensiTaxSlipsController, PayrollTaxController } from './tax.controller.js';

export { PAYROLL_PERMISSIONS } from './public/permissions.js';

/** Penggajian (M11 HRD-2, ADR-041, PostgreSQL schema `payroll`): salary structure, runs, approval, payments. Reads HRD only through hr/public. */
@Global()
@Module({
  controllers: [
    PayrollController,
    AbsensiSlipsController,
    PayrollSlipPinsController,
    AbsensiLoansController,
    PayrollLoansController,
    PayrollTaxController,
    AbsensiTaxSlipsController,
  ],
  providers: [
    PayrollCrypto,
    PayrollSetupService,
    PayrollSettingsService,
    PayrollRunsService,
    PayrollPaymentsService,
    PayrollApprovalHandler,
    PayrollSlipsService,
    PayrollAssistantTools,
    PayrollLoansService,
    PayrollIrregularService,
    PayrollTaxService,
    PayrollReportsService,
  ],
})
export class PayrollModule {}
