# Architect — M2 (2026-11-09)
- **Modul baru `inventory`** (`apps/api/src/modules/inventory/`) dengan **schema PostgreSQL `inventory`** (pertama di luar `core`, ADR-003).
- **Mesin stok** (`application/stock-engine.ts`) adalah satu-satunya penulis `stock_movements`/`stock_balances`/`product_costs`; dokumen (transfer, opname, penyesuaian, stok awal) dan modul lain (M3/M6/M7 via `public/inventory.facade.ts`) memanggilnya di dalam transaksi pemanggil.
- **Kunci baris:** saldo dikunci `SELECT … FOR UPDATE` dengan urutan (product_id, location_id, batch_id) agar bebas deadlock.
- **Integrasi:** organisasi (jenis gudang dari cabang, lokasi TRANSIT) & produk (satuan, faktor, lacak batch) lewat facade; approval lewat `ApprovalFacade` + handler event (ADR-014).
- **ADR:** 013 (minus & batch), 014 (kunci opname & posting lewat approval).
