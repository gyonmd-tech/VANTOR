# Architect — M5 (2026-11-11)
- Modul baru `sales` (schema `sales`): sales_orders(+lines, +reservations), deliveries(+lines), sales_invoices(+lines), customer_receipts(+allocations), salesman_deposits, sales_returns(+lines), ar_items. Promo di `core/pricing` (`core.promotions`, ADR-021). Kolom `core.customer_profiles.salesman_id`.
- Facade dipakai: PricingFacade (resolve + promotions), InventoryFacade (reserve/release/issueReserved/receive — ADR-019), PartnersFacade (pelanggan, limit, termin), ApprovalFacade (SO, SRT), NumberingFacade, AccountingFacade (assertPeriodOpen, postDocument, cashAccountFor — ADR-020), SettingsService (PPN, batas diskon).
- Accounting membaca `SalesFacade` (rincian faktur/retur untuk posting, sisa piutang untuk checklist). Event baru: `sales.SalesInvoicePosted`, `sales.SalesReturnReceived`; DO/RTW lewat `inventory.StockPosted`.
- ADR: 019 (reservasi & DO), 020 (pelunasan, giro, salesman), 021 (promo bersama).
