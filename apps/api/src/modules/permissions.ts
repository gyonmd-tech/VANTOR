import { collectPermissions } from '../platform/permissions/permission-registry.js';
import { IDENTITY_PERMISSIONS } from './core/identity/public/permissions.js';
import { PRODUCT_PERMISSION_DEFS } from './core/products/public/permissions.js';
import { ORGANIZATION_PERMISSIONS } from './core/organization/public/permissions.js';
import { USER_PERMISSIONS } from './core/users/public/permissions.js';
import { SETTINGS_PERMISSIONS } from './core/settings/public/index.js';
import { NUMBERING_PERMISSIONS } from './core/numbering/public/permissions.js';
import { APPROVAL_PERMISSIONS } from './core/approvals/public/permissions.js';
import { SYSTEM_PERMISSIONS } from './core/system/public/permissions.js';
import { COMPANY_MODULE_PERMISSIONS } from './core/company-modules/company-modules.module.js';
import { PRICING_PERMISSIONS } from './core/pricing/public/permissions.js';
import { PARTNER_PERMISSIONS } from './core/partners/public/permissions.js';
import { DATAHUB_PERMISSIONS } from './core/datahub/public/permissions.js';
import { INVENTORY_PERMISSIONS } from './inventory/public/permissions.js';
import { PURCHASING_PERMISSIONS } from './purchasing/public/permissions.js';
import { ACCOUNTING_PERMISSIONS } from './accounting/public/permissions.js';
import { SALES_PERMISSIONS } from './sales/public/permissions.js';
import { DISTRIBUTION_PERMISSIONS } from './distribution/public/permissions.js';
import { POS_PERMISSIONS } from './pos/public/permissions.js';
import { ANALYTICS_PERMISSIONS } from './analytics/analytics.module.js';
import { OFFICE_PERMISSIONS } from './office/office.module.js';
import { ASSISTANT_PERMISSIONS } from './assistant/assistant.permissions.js';
import { HR_PERMISSIONS } from './hr/hr.module.js';
import { PAYROLL_PERMISSIONS } from './payroll/payroll.module.js';

/** Every permission in the system. Add each new module's list here. */
export const ALL_PERMISSIONS = collectPermissions(
  IDENTITY_PERMISSIONS,
  PRODUCT_PERMISSION_DEFS,
  ORGANIZATION_PERMISSIONS,
  USER_PERMISSIONS,
  SETTINGS_PERMISSIONS,
  NUMBERING_PERMISSIONS,
  APPROVAL_PERMISSIONS,
  SYSTEM_PERMISSIONS,
  COMPANY_MODULE_PERMISSIONS,
  PRICING_PERMISSIONS,
  PARTNER_PERMISSIONS,
  DATAHUB_PERMISSIONS,
  INVENTORY_PERMISSIONS,
  PURCHASING_PERMISSIONS,
  ACCOUNTING_PERMISSIONS,
  SALES_PERMISSIONS,
  DISTRIBUTION_PERMISSIONS,
  POS_PERMISSIONS,
  ANALYTICS_PERMISSIONS,
  OFFICE_PERMISSIONS,
  ASSISTANT_PERMISSIONS,
  HR_PERMISSIONS,
  PAYROLL_PERMISSIONS,
);
