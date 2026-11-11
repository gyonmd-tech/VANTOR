# Architect — M6 (2026-11-11)
- Modul baru `distribution` (schema `distribution`): pick_lists(+lines), trips, trip_stops, trip_expenses, trip_settlements, attachments, offline_ops. Master `core.vehicles`, `core.employees` (core/organization), `customer_profiles.cod`.
- Facade dipakai: SalesFacade (DO siap muat, depart/confirm, reduceDeliveryLine, RCV kolektor karyawan, retur jemput), InventoryFacade (moveReserved, swapReservation, release, shipTransfer), PurchasingFacade (PO dijemput), AccountingFacade (rekening Kas Sopir, postDocument, assertPeriodOpen), ApprovalFacade (TRIP_EXPENSE), NumberingFacade (PCK, TRP), SettingsService (batas biaya).
- Event baru: `distribution.TripDeparted`, `distribution.TripSettled` (dashboard/M9); jurnal uang jalan & settlement lewat postDocument.
- ADR: 022 (picking STAGING & trip), 023 (offline idempoten), 024 (Kas Sopir & Tutup trip).
- Mode gagal: berangkat parsial (satu transaksi, rollback), konfirmasi ganda (offline_ops), konfirmasi offline terlambat ke periode tertutup (tanggal server + ADR-018).
