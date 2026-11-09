/**
 * Every permission key the API checks, shared with the web app (to hide UI the user cannot use).
 * Format: `<module>.<resource>.<action>`. The API's per-module lists must use these constants.
 */
export const P = {
  product: { view: 'core.product.view', create: 'core.product.create', update: 'core.product.update' },
  category: { manage: 'core.category.manage' },
  partner: { view: 'core.partner.view', manage: 'core.partner.manage' },
  price: { view: 'core.price.view', manage: 'core.price.manage' },
  datahub: { import: 'core.datahub.import', export: 'core.datahub.export' },
  branch: { view: 'core.branch.view', manage: 'core.branch.manage' },
  user: { view: 'core.user.view', manage: 'core.user.manage' },
  role: { manage: 'core.role.manage' },
  setting: { view: 'core.setting.view', manage: 'core.setting.manage' },
  numbering: { manage: 'core.numbering.manage' },
  approvalRule: { manage: 'core.approval_rule.manage' },
  approval: { decide: 'core.approval.decide' },
  system: { view: 'core.system.view', manage: 'core.system.manage' },
  audit: { view: 'core.audit.view' },
} as const;

/** Permissions that grant entry to the /admin area (any one of them). */
export const ADMIN_AREA_PERMISSIONS = [
  P.branch.view,
  P.user.view,
  P.role.manage,
  P.setting.view,
  P.numbering.manage,
  P.approvalRule.manage,
  P.system.view,
  P.audit.view,
  P.category.manage,
  P.partner.view,
  P.price.view,
  P.datahub.import,
  P.datahub.export,
] as const;

/** Human labels for grouping permissions in the role matrix UI. */
export const PERMISSION_GROUPS: { module: string; label: string }[] = [
  { module: 'core.product', label: 'Produk' },
  { module: 'core.category', label: 'Kategori & merek' },
  { module: 'core.partner', label: 'Mitra' },
  { module: 'core.price', label: 'Daftar harga' },
  { module: 'core.datahub', label: 'Data Hub' },
  { module: 'core.branch', label: 'Organisasi' },
  { module: 'core.user', label: 'Pengguna' },
  { module: 'core.role', label: 'Peran' },
  { module: 'core.setting', label: 'Pengaturan' },
  { module: 'core.numbering', label: 'Penomoran' },
  { module: 'core.approval_rule', label: 'Aturan approval' },
  { module: 'core.approval', label: 'Approval' },
  { module: 'core.system', label: 'Analitik sistem' },
  { module: 'core.audit', label: 'Audit log' },
];
