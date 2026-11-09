# ADR-012: Daftar harga bertanggal berlaku dan aturan resolusi harga

**Status:** Accepted (2026-11-09)
**Date:** 2026-11-09
**Feature:** m1b-master-data-hub
**Author:** 10x-Team (Architect + DBA)

## Context
Harga berbeda per saluran (Retail, Grosir 1, Grosir 2) **dan** per cabang (jawaban pemilik). Kenaikan harga pabrik diumumkan sebelumnya, jadi pemilik memilih harga **bertanggal berlaku** (Q1). M0 menyimpan `products.retail_price` (satu harga) — tidak cukup.

## Decision
- `core.price_lists` (kode, nama, saluran) + `core.price_list_items` (daftar, produk, satuan, cabang/nil-UUID untuk semua, `min_qty`, `price`, `valid_from` date). Kunci unik = semua kolom kecuali harga. Item bersifat **append-mostly**: harga yang `valid_from < hari ini` tidak boleh diubah (CORE-R20).
- **Resolusi (CORE-R21)** sebagai fungsi domain murni + `PricingFacade.resolve({ priceListId, productId, uomCode, branchId, qty, date })`: (1) per kunci (cabang, min_qty) ambil item `valid_from ≤ date` terbaru; (2) bila ada item cabang, abaikan item umum; (3) dari tingkat `min_qty ≤ qty` ambil `min_qty` tertinggi.
- `products.retail_price` dihapus; nilainya dimigrasikan menjadi item RETAIL (PCS/satuan dasar, semua cabang, min 1, berlaku tanggal migrasi). Daftar produk menampilkan harga retail yang berlaku hari ini.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Harga tanpa tanggal (update di tempat) | Sederhana | Perubahan harus tepat waktu; riwayat hanya di audit | Pemilik memilih bertanggal |
| `valid_from` + `valid_to` eksplisit | Query rentang mudah | Harus menjaga tidak tumpang tindih saat insert | `valid_to` implisit = item berikutnya; lebih sedikit invarian |
| Harga di kolom produk per saluran | Query cepat | Tidak mendukung cabang/min qty/tanggal | Tidak memenuhi kebutuhan |

## Consequences
### Positive
- Harga terjadwal & riwayat harga gratis; dasar analisis margin (M8).
### Negative
- Query harga butuh "item terbaru per kunci" (DISTINCT ON) — diindeks per produk.
### Risks
- Banyak tingkat & cabang → membingungkan; UI menampilkan harga yang **berlaku** dan yang **terjadwal** terpisah.

## Dependencies
ADR-003. Dipakai Sales (M5), POS (M7), Data Hub (ADR-011).
