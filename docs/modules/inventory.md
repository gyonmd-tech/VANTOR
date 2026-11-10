# Spek Modul: Inventory / Warehouse

**Kode:** `inventory` (schema PostgreSQL `inventory`) · **Status:** Stable (v0.3.0) · **Milestone:** M2 · **Terakhir diupdate:** 2026-11-10
**ADR terkait:** ADR-004, ADR-013, ADR-014 · **Spec:** `.10x/specs/2026-11-09-m2-inventory-design.md`

> Sumber kebenaran tunggal untuk **stok fisik dan nilainya**. Modul lain tidak pernah mengubah stok secara langsung: mereka memanggil `InventoryFacade` di dalam transaksinya sendiri.

---

## 1. Scope
| Masuk v1 (M2) | Tidak masuk v1 |
|---|---|
| Buku stok & saldo per produk × rak × batch | Serial number per unit |
| Batch + kedaluwarsa, FEFO (gudang pusat) | Putaway otomatis, slotting, wave picking |
| Transfer antar gudang dengan stok "dalam perjalanan" | Cross-docking |
| Stock opname per rak (kunci rak), penyesuaian lewat approval | Scanner RF khusus (cukup HP / scanner USB) |
| Harga pokok rata-rata bergerak per produk | FIFO costing |
| Min/max per gudang → daftar "perlu dipesan" | Forecast (M8, Python); reservasi SO (M5) |

## 2. Facade publik (`modules/inventory/public/inventory.facade.ts`)
| Method | Dipanggil oleh | Efek |
|---|---|---|
| `receive(tx, actor, {warehouseId, locationId?, movementType, source…, lines[{productId, qtyBase, unitCost, batchNo?, expiryDate?}]})` | Purchasing GR (M3), retur penjualan | + stok; baris berbiaya menggeser rata-rata |
| `issue(tx, actor, {warehouseId, locationId?, movementType, source…, lines[{productId, qtyBase}]})` | Distribusi DO (M6), POS (M7) | − stok; gudang: FEFO & tidak boleh minus; toko: dari satu rak, boleh minus. Mengembalikan HPP per baris |

Semua penulisan stok lewat satu kelas: `StockEngine` (`application/stock-engine.ts`). Urutan kunci: `product_costs` (urut product_id) lalu `stock_balances` (urut product, location, batch).

## 3. Data
`batches`, `stock_balances` (unik product×location×batch; nil UUID = tanpa batch), `stock_movements` (append-only, qty bertanda, unit_cost), `product_costs`, `location_locks`, `stock_transfers`/`_lines`, `stock_counts`/`_lines`, `stock_adjustments`/`_lines`, `reorder_rules`. Kolom yang menunjuk `core` (produk, gudang, rak) berupa UUID tanpa FK lintas schema (ADR-001).

Lokasi **TRANSIT** dibuat sistem satu per gudang saat transfer pertama; tidak bisa dibuat/diubah manual (INV-R09).

## 4. Aturan bisnis
| ID | Aturan |
|---|---|
| INV-R01 | Gudang (cabang WAREHOUSE/OFFICE) dan rak TRANSIT tidak boleh < 0. Toko (cabang STORE) boleh < 0 dan tampil di Pengecualian (ADR-013) |
| INV-R02 | Semua qty dalam satuan dasar; dokumen menyimpan satuan & faktor input |
| INV-R03 | Rata-rata hanya berubah oleh barang masuk berbiaya (stok awal, penerimaan pembelian). Bila stok perusahaan ≤ 0, rata-rata = harga masuk |
| INV-R04 | FEFO: ED terdekat dulu, tanpa ED terakhir, lalu kode rak; batch lewat ED, rak karantina/TRANSIT/terkunci dilewati |
| INV-R05 | Rak yang sedang di-opname tidak bisa menerima/mengeluarkan stok (kecuali posting opname itu sendiri) |
| INV-R06 | Transfer: stok asal berkurang saat dikirim (masuk TRANSIT tujuan); tujuan memindahkan ke rak saat diterima; selisih wajib catatan |
| INV-R07 | Penyesuaian (manual, selisih opname, selisih transfer) lewat approval ADJ: L1 Kepala Gudang, L2 Manajer Operasional bila nilai kotor ≥ Rp 1 jt |
| INV-R08 | Stok awal hanya untuk kombinasi yang belum punya pergerakan lain; impor ulang yang sama = tidak berubah |
| INV-R09 | Lokasi TRANSIT dikelola sistem |

## 5. Status dokumen
- **Transfer:** REQUESTED → APPROVED → SHIPPED → RECEIVED / RECEIVED_WITH_VARIANCE; REQUESTED → REJECTED; REQUESTED/APPROVED → CANCELLED. Asal PUSH langsung APPROVED.
- **Opname:** COUNTING → (tanpa selisih) POSTED · (ada selisih) PENDING_APPROVAL → POSTED (disetujui) / COUNTING (ditolak); COUNTING → CANCELLED.
- **Penyesuaian:** PENDING_APPROVAL → POSTED / REJECTED. Selisih transfer yang ditolak tetap di TRANSIT (terlihat di stok).

## 6. Izin
`inventory.stock.view`, `inventory.stock.view_cost`, `inventory.transfer.request|manage|receive`, `inventory.count.manage`, `inventory.adjustment.create`, `inventory.reorder.manage`. Semua dokumen juga dicek terhadap cabang gudang (akses cabang pengguna).

## 7. Event
`inventory.StockPosted` per posting: movementType, sumber, nilai bertanda (transfer bernilai 0), baris (produk, gudang, qty, unit cost) — dasar jurnal persediaan M4.
Konsumsi: `core.ApprovalApproved/Rejected` dengan docType `ADJ` → posting/tolak penyesuaian (idempoten).

## 8. Layar
`/inventory` Stok · `/inventory/stock-card` · `/inventory/transfers` (+ detail, terima di HP) · `/inventory/counts` (+ layar hitung dengan scan) · `/inventory/adjustments` · `/inventory/exceptions` · `/inventory/reorder`.

## 9. Keputusan atas pertanyaan terbuka
| # | Pertanyaan | Keputusan |
|---|---|---|
| 1 | Toko boleh menjual stok minus? | Ya, sementara; muncul di Pengecualian (Q1, ADR-013) |
| 2 | Semua produk dilacak batch? | Tidak: flag "lacak batch" per produk; batch hanya di gudang pusat (ADR-013) |
| 3 | Reorder point manual atau otomatis? | M2: min/max manual (UI + impor); hitungan otomatis di M8 |
