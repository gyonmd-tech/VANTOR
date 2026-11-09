import { collectPermissions } from '../platform/permissions/permission-registry.js';
import { IDENTITY_PERMISSIONS } from './core/identity/public/permissions.js';
import { PRODUCT_PERMISSION_DEFS } from './core/products/public/permissions.js';

/** Every permission in the system. Add each new module's list here. */
export const ALL_PERMISSIONS = collectPermissions(IDENTITY_PERMISSIONS, PRODUCT_PERMISSION_DEFS);
