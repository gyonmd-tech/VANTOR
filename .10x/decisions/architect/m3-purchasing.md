# Architect — M3 (2026-11-10)
- **Modul baru `purchasing`** (`apps/api/src/modules/purchasing/`), **schema PostgreSQL `purchasing`**: purchase_requests(+lines), purchase_orders(+lines), goods_receipts(+lines), purchase_returns(+lines), supplier_invoices(+lines).
- Lintas modul hanya lewat facade: `PartnersFacade` (supplier aktif, termin, toleransi — baru), `ProductsFacade`, `OrganizationFacade`, `InventoryFacade.receive` + **`InventoryFacade.issueExact`** (baru: keluar dari rak & batch tertentu untuk retur), `ApprovalFacade`, `NumberingFacade`, `SettingsFacade` (pajak).
- Inventory tidak tahu purchasing; purchasing memanggil facade di dalam transaksinya (ADR-004).
- Approval PO / PRT / PI lewat event (pola ADR-014).
- ADR: 015 (harga, diskon, bonus, PPN), 016 (toleransi, karantina, 3-way match).
