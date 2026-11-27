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
  /** ADR-037: switch company modules on/off (Administrasi › Modul). */
  module: { manage: 'core.module.manage' },
  /** ADR-030: the simulator account moves the business clock (dev/demo only; not granted to ADMIN). */
  sim: { clock: 'core.sim.clock' },
  /** M8 Analitik (ADR-031): one permission per topic page. */
  analytics: { sales: 'analytics.sales.view', stock: 'analytics.stock.view', finance: 'analytics.finance.view', store: 'analytics.store.view', delivery: 'analytics.delivery.view' },
  /** M9b Asisten AI (ADR-035): ask (every role), configure the provider, read the question log. */
  assistant: { use: 'assistant.chat.use', settings: 'assistant.settings.manage', logs: 'assistant.log.view' },
  /** M9a Kantor 3D (ADR-033): watch the office (Replay & Live). Read-only. */
  office: { view: 'office.scene.view' },
  /** M10 HRD (ADR-038/039): the HR back office — people, organisation, schedules, attendance board, leave & overtime decisions. */
  hr: {
    view: 'hr.employee.view',
    manage: 'hr.employee.manage',
    sensitive: 'hr.sensitive.view',
    schedule: 'hr.schedule.manage',
    attendance: 'hr.attendance.view',
    decide: 'hr.request.decide',
    settings: 'hr.settings.manage',
    audit: 'hr.access_log.view',
  },
  /** M11 HRD-2 Penggajian (ADR-041): prepare runs, see unmasked amounts, pay, and set the salary structure. */
  payroll: {
    view: 'payroll.run.view',
    prepare: 'payroll.run.prepare',
    amounts: 'payroll.amount.view',
    pay: 'payroll.run.pay',
    settings: 'payroll.settings.manage',
  },
  /** M10 Absensi (ADR-039): an employee's own attendance & requests, and a supervisor's team (by scope). */
  attendance: { self: 'attendance.self.use', team: 'attendance.team.view' },
  audit: { view: 'core.audit.view' },
  stock: { view: 'inventory.stock.view', viewCost: 'inventory.stock.view_cost' },
  transfer: { request: 'inventory.transfer.request', manage: 'inventory.transfer.manage', receive: 'inventory.transfer.receive' },
  count: { manage: 'inventory.count.manage' },
  adjustment: { create: 'inventory.adjustment.create' },
  /** M8 adds forecast → min/max proposals (spec D8). */
  reorder: { manage: 'inventory.reorder.manage', propose: 'inventory.reorder.propose', approve: 'inventory.reorder.approve' },
  purchaseRequest: { create: 'purchasing.request.create' },
  purchaseOrder: { view: 'purchasing.order.view', manage: 'purchasing.order.manage' },
  goodsReceipt: { create: 'purchasing.receipt.create' },
  purchaseReturn: { manage: 'purchasing.return.manage' },
  supplierInvoice: { manage: 'purchasing.invoice.manage' },
  accReport: { view: 'accounting.report.view' },
  coa: { manage: 'accounting.coa.manage' },
  journal: { manage: 'accounting.journal.manage' },
  ap: { view: 'accounting.ap.view' },
  payment: { manage: 'accounting.payment.manage' },
  cash: { manage: 'accounting.cash.manage' },
  period: { manage: 'accounting.period.manage' },
  salesOrder: { view: 'sales.order.view', manage: 'sales.order.manage' },
  delivery: { manage: 'sales.delivery.manage' },
  customerReceipt: { manage: 'sales.receipt.manage' },
  collect: { field: 'sales.collection.create' },
  salesReturn: { manage: 'sales.return.manage' },
  ar: { view: 'sales.ar.view' },
  promo: { manage: 'core.promo.manage' },
  vehicle: { manage: 'core.vehicle.manage' },
  employee: { manage: 'core.employee.manage' },
  picklist: { view: 'distribution.picklist.view', manage: 'distribution.picklist.manage' },
  trip: { view: 'distribution.trip.view', manage: 'distribution.trip.manage', drive: 'distribution.trip.drive', settle: 'distribution.trip.settle' },
  distReport: { view: 'distribution.report.view' },
  posSale: { create: 'pos.sale.create' },
  posSession: { manage: 'pos.session.manage' },
  posOverride: { approve: 'pos.override.approve' },
  posTerminal: { manage: 'pos.terminal.manage' },
  posCash: { manage: 'pos.cash.manage' },
  posReport: { view: 'pos.report.view' },
  posSettlement: { manage: 'pos.settlement.manage' },
  posProvider: { manage: 'pos.provider.manage' },
} as const;

/** Permissions that grant entry to the Store (POS back-office) area (any one of them). */
export const STORE_AREA_PERMISSIONS = ['pos.terminal.manage', 'pos.cash.manage', 'pos.report.view', 'pos.settlement.manage', 'pos.provider.manage'] as const;

/** Permissions that grant entry to the Distribution area (any one of them). */
export const DISTRIBUTION_AREA_PERMISSIONS = [P.picklist.view, P.picklist.manage, P.trip.view, P.trip.manage, P.trip.settle, P.distReport.view, P.vehicle.manage, P.employee.manage] as const;

/** Permissions that grant entry to the Sales area (any one of them). */
export const SALES_AREA_PERMISSIONS = [P.salesOrder.view, P.salesOrder.manage, P.delivery.manage, P.customerReceipt.manage, P.collect.field, P.salesReturn.manage, P.ar.view, P.promo.manage] as const;

/** Permissions that grant entry to the Finance area (any one of them). */
export const ACCOUNTING_AREA_PERMISSIONS = [P.accReport.view, P.coa.manage, P.journal.manage, P.ap.view, P.payment.manage, P.cash.manage, P.period.manage] as const;

/** Permissions that grant entry to the Purchasing area (any one of them). */
export const PURCHASING_AREA_PERMISSIONS = [
  P.purchaseRequest.create,
  P.purchaseOrder.view,
  P.purchaseOrder.manage,
  P.goodsReceipt.create,
  P.purchaseReturn.manage,
  P.supplierInvoice.manage,
] as const;

/** Permissions that grant entry to the Inventory area (any one of them). */
export const INVENTORY_AREA_PERMISSIONS = [
  P.stock.view,
  P.transfer.request,
  P.transfer.manage,
  P.transfer.receive,
  P.count.manage,
  P.adjustment.create,
  P.reorder.manage,
] as const;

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
  { module: 'office.scene', label: 'Kantor 3D' },
  { module: 'assistant.chat', label: 'Asisten AI: bertanya' },
  { module: 'assistant.settings', label: 'Asisten AI: pengaturan' },
  { module: 'assistant.log', label: 'Asisten AI: log pertanyaan' },
  { module: 'inventory.stock', label: 'Stok' },
  { module: 'inventory.transfer', label: 'Transfer stok' },
  { module: 'inventory.count', label: 'Stock opname' },
  { module: 'inventory.adjustment', label: 'Penyesuaian stok' },
  { module: 'inventory.reorder', label: 'Titik pesan ulang' },
  { module: 'purchasing.request', label: 'Permintaan pembelian' },
  { module: 'purchasing.order', label: 'Purchase order' },
  { module: 'purchasing.receipt', label: 'Penerimaan barang' },
  { module: 'purchasing.return', label: 'Retur pembelian' },
  { module: 'purchasing.invoice', label: 'Tagihan supplier' },
  { module: 'accounting.report', label: 'Laporan keuangan' },
  { module: 'accounting.coa', label: 'Daftar akun' },
  { module: 'accounting.journal', label: 'Jurnal manual' },
  { module: 'accounting.ap', label: 'Utang supplier' },
  { module: 'accounting.payment', label: 'Pembayaran supplier' },
  { module: 'accounting.cash', label: 'Kas & bank' },
  { module: 'accounting.period', label: 'Periode akuntansi' },
  { module: 'sales.order', label: 'Sales order' },
  { module: 'sales.delivery', label: 'Surat jalan' },
  { module: 'sales.receipt', label: 'Pelunasan pelanggan' },
  { module: 'sales.collection', label: 'Tagihan lapangan' },
  { module: 'sales.return', label: 'Retur penjualan' },
  { module: 'sales.ar', label: 'Piutang' },
  { module: 'core.promo', label: 'Promo' },
  { module: 'core.vehicle', label: 'Armada' },
  { module: 'core.employee', label: 'Kru (sopir & kenek)' },
  { module: 'distribution.picklist', label: 'Pick list' },
  { module: 'distribution.trip', label: 'Trip pengiriman' },
  { module: 'distribution.report', label: 'Laporan distribusi' },
  { module: 'pos.sale', label: 'Kasir: transaksi' },
  { module: 'pos.session', label: 'Kasir: sesi laci' },
  { module: 'pos.override', label: 'Kasir: PIN atasan' },
  { module: 'pos.terminal', label: 'Terminal kasir' },
  { module: 'pos.cash', label: 'Uang toko' },
  { module: 'pos.report', label: 'Laporan toko' },
  { module: 'pos.settlement', label: 'Pencairan EDC/QRIS' },
  { module: 'pos.provider', label: 'Penyedia pembayaran' },
];
