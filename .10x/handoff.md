# Handoff → SDE (M5 Sales Grosir + AR)

Desain disetujui 2026-11-11. Baca: spec `.10x/specs/2026-11-11-m5-sales-design.md`, ADR-019 (reservasi & DO), ADR-020 (pelunasan/giro/salesman), ADR-021 (promo), rencana `decisions/engineering-manager/m5-sales.md`.
Titik sambung: `PricingFacade.resolve`, `InventoryFacade` (tambah reserve/release/issueReserved), mesin posting M4 (`EventPoster` + `LedgerService`), `AccountingFacade.assertPeriodOpen`, rekening kas M4.
Pola M0–M4 tetap berlaku (lihat ADR & handoff sebelumnya di git log).
