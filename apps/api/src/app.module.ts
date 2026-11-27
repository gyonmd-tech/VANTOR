import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { PlatformModule } from './platform/platform.module.js';
import { IdentityModule } from './modules/core/identity/identity.module.js';
import { ProductsModule } from './modules/core/products/products.module.js';
import { OrganizationModule } from './modules/core/organization/organization.module.js';
import { UsersModule } from './modules/core/users/users.module.js';
import { SettingsModule } from './modules/core/settings/settings.module.js';
import { NumberingModule } from './modules/core/numbering/numbering.module.js';
import { ApprovalsModule } from './modules/core/approvals/approvals.module.js';
import { SystemModule } from './modules/core/system/system.module.js';
import { CompanyModulesModule } from './modules/core/company-modules/company-modules.module.js';
import { HrModule } from './modules/hr/hr.module.js';
import { PayrollModule } from './modules/payroll/payroll.module.js';
import { PricingModule } from './modules/core/pricing/pricing.module.js';
import { PartnersModule } from './modules/core/partners/partners.module.js';
import { DataHubModule } from './modules/core/datahub/datahub.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { PurchasingModule } from './modules/purchasing/purchasing.module.js';
import { AccountingModule } from './modules/accounting/accounting.module.js';
import { SalesModule } from './modules/sales/sales.module.js';
import { DistributionModule } from './modules/distribution/distribution.module.js';
import { PosModule } from './modules/pos/pos.module.js';
import { AnalyticsModule } from './modules/analytics/analytics.module.js';
import { OfficeModule } from './modules/office/office.module.js';
import { AssistantModule } from './modules/assistant/assistant.module.js';
import { HealthController } from './health.controller.js';

const isDev = (process.env.NODE_ENV ?? 'development') === 'development';

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL ?? 'info',
        genReqId: (req, res) => {
          const id = (req.headers['x-request-id'] as string | undefined) ?? randomUUID();
          res.setHeader('x-request-id', id);
          return id;
        },
        redact: ['req.headers.cookie', 'req.headers["x-csrf-token"]', 'res.headers["set-cookie"]'],
        ...(isDev ? { transport: { target: 'pino-pretty', options: { singleLine: true } } } : {}),
      },
    }),
    PlatformModule,
    IdentityModule,
    ProductsModule,
    OrganizationModule,
    UsersModule,
    SettingsModule,
    NumberingModule,
    ApprovalsModule,
    SystemModule,
    CompanyModulesModule,
    HrModule,
    PricingModule,
    PartnersModule,
    DataHubModule,
    InventoryModule,
    PurchasingModule,
    AccountingModule,
    PayrollModule,
    SalesModule,
    DistributionModule,
    PosModule,
    AnalyticsModule,
    OfficeModule,
    AssistantModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
