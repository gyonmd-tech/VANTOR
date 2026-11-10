# Handoff → SDE (M4 Accounting)

Desain disetujui 2026-11-10. Baca: spec `.10x/specs/2026-11-10-m4-accounting-design.md`, ADR-017 (posting & replay), ADR-018 (periode), rencana `decisions/engineering-manager/m4-accounting.md`, pendekatan `decisions/senior-engineer/m4-accounting.md`.

Titik sambung:
- Event tersimpan di `core.outbox_events` (payload = envelope DomainEvent). Tipe: `inventory.StockPosted`, `purchasing.GoodsReceived|PurchaseReturned|SupplierInvoiceReady`.
- `StockPosted` GR/RET dilewati (dijurnal dari event pembelian).
- Pola M0–M3 tetap: facade `public/`, approval via event, kode error → HTTP, tanpa `Promise.all` di tx, migrasi via `migrate diff` + `deploy`, Suspense untuk hook URL & `new Date()` di web, E2E `workers: 1`.
