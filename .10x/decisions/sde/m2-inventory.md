# SDE — M2 Inventory (2026-11-10)

## Yang dibangun
- Modul `apps/api/src/modules/inventory/` (schema `inventory`, migrasi `20261109120000_m2_inventory`): `domain/` (stock, documents), `application/` (stock-engine, adjustments, transfers, counts, stock-queries, approval.handler, stocks/reorder importer, support), `http/inventory.controller.ts`, `public/` (facade, events, permissions).
- Facade core baru: `OrganizationFacade.warehouses/warehouseIdsByCode/locations/locationsOf/ensureTransitLocation`, `ProductsFacade.stockInfo/stockInfoByCodes/byBarcode/index`, `UsersFacade.names`.
- Web `apps/web/src/app/(app)/inventory/*`, `features/inventory/*` (hook API, `ProductPicker` dengan scan Enter, `StatusBadge`, `WarehouseSelect`).
- Python `vantor_data/inventory` + `uv run seed-stock`.

## Keputusan implementasi
- Penerimaan transfer membaca batch yang ada di TRANSIT dari **buku stok** (pergerakan `TRF_IN` dokumen itu), bukan tabel picks terpisah.
- Pindah TRANSIT → rak saat terima memakai jenis pergerakan baru `MOVE` (nilai 0, tidak menggeser rata-rata).
- Nilai approval penyesuaian = **nilai kotor** (|baris| dijumlah) agar kerugian tidak tertutup baris lain; `total_value` menyimpan nilai bersih.
- Satu produk sekali per transfer (`INV_DUPLICATE_LINE`) supaya alokasi FEFO per produk tidak perlu dibagi antar baris.
- `GET /inventory/warehouses` mengembalikan semua gudang aktif + `accessible` (toko memilih DC sumber), rak hanya untuk yang bisa diakses.

## Tech debt
| ID | Hal | Kapan |
|---|---|---|
| TD-15 | Peringatan pg "client.query() when already executing" di integration (pola M1) | M3 awal |
| TD-16 | Daftar stok mengurutkan lewat `ProductsFacade.index` (semua id produk per request) — cukup untuk ribuan SKU, perlu kolom urut/denormalisasi bila > 50 rb | M8 |
| TD-17 | Selisih transfer yang ditolak tetap di TRANSIT tanpa aksi lanjutan di UI (perlu "kembalikan ke asal" atau penyesuaian baru) | M6 |
| TD-18 | Konfirmasi memakai `window.confirm/prompt` (sejalan TD-7) | Saat shadcn/TD-3 |
