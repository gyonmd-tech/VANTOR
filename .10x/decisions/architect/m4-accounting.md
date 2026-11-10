# Architect — M4 (2026-11-10)
- **Modul baru `accounting`** (`apps/api/src/modules/accounting/`), schema PostgreSQL `accounting`: accounts, account_mappings, fiscal_periods, journal_entries(+lines), cash_accounts, ap_items, supplier_payments(+allocations), cash_vouchers(+lines).
- Accounting membaca event (ADR-017) dan membaca data lewat facade: `PurchasingFacade` (baru: rincian tagihan/retur untuk posting, `markInvoicePaid`/`unmarkInvoicePaid`), `InventoryFacade.warehouseBranches` + `stockValueByBranch` (rekonsiliasi), `OrganizationFacade` (cabang HO), `PartnersFacade`, `ApprovalFacade`, `NumberingFacade`.
- Purchasing memanggil `AccountingFacade.assertPeriodOpen` untuk tanggal tagihan (ADR-018). Dependency satu arah tiap kebutuhan; boundary dicek dependency-cruiser.
- Approval PAY / CB / JV lewat event `core.ApprovalApproved/Rejected` (pola ADR-014).
- Invarian: Σ debit = Σ kredit per entri (domain + trigger DEFERRABLE), `source_event_id` unik.
- ADR: 017 (mesin posting & replay), 018 (periode & event terlambat).
