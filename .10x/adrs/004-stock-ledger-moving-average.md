# ADR-004: Stock ledger append-only + moving average + facade sinkron

**Status:** Accepted (2026-11-08)
**Date:** 2026-11-08
**Feature:** sinergi-erp-foundation
**Author:** 10x-Team (Architect + DBA)

## Context
Stok dipengaruhi oleh 5 modul (Purchasing, Sales/Distribusi, POS, Inventory, retur). Stok harus akurat real-time untuk kasir dan reservasi, bisa diaudit sampai dokumen sumber, dan nilainya harus cocok dengan buku besar. Distributor di Indonesia umumnya memakai metode rata-rata.

## Decision
1. **`inventory.stock_movements` append-only** sebagai sumber kebenaran. `stock_balances` adalah cache yang diperbarui di transaksi yang sama (row lock per produk × lokasi × batch).
2. Modul lain mengubah stok **hanya** lewat facade `InventoryFacade` (`receive`, `issue`, `reserve`, `release`, `transfer`) yang dipanggil **di dalam transaksi DB pemanggil**, sehingga dokumen dan stok konsisten secara atomik.
3. Penilaian persediaan memakai **moving average per produk per perusahaan**. Barang keluar dicatat dengan `unit_cost` saat itu, dan nilainya ikut dikirim dalam event untuk jurnal HPP.
4. Batch + ED per produk (opsional per produk via flag `track_batch`), alokasi FEFO.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Hanya tabel saldo (update qty langsung) | Sederhana | Tidak bisa diaudit, sulit rekonsiliasi | Melanggar prinsip "dokumen adalah raja" |
| Stok diubah via event async | Modul lebih lepas | Kasir bisa menjual stok yang sudah habis, ada jeda inkonsistensi | Stok butuh konsistensi kuat |
| FIFO costing | Akurat per lapisan biaya | Kompleks (cost layer), lebih berat | Rata-rata cukup dan umum. FIFO bisa ditambah lewat ADR baru |
| Moving average per gudang | Biaya per lokasi | Transfer harus membawa nilai, sehingga lebih rumit | Satu perusahaan, satu harga pokok, lebih sederhana |

## Consequences
### Positive
- Kartu stok lengkap dan bisa ditelusuri ke dokumen. Invarian I2–I4 bisa diuji otomatis.
- Tidak ada jeda antara transaksi dan stok.

### Negative
- Modul operasional bergantung langsung (sinkron) pada Inventory.
- Row lock bisa jadi titik antre pada SKU yang sangat laris saat jam sibuk kasir.

### Risks
- Kontensi lock pada SKU populer. **Mitigasi:** transaksi pendek, urutan lock konsisten (urut `product_id`) untuk mencegah deadlock, uji beban di M7.
- Retur/pembatalan mengacaukan rata-rata. **Mitigasi:** aturan INV-R03 dan test khusus.

## Dependencies
- ADR-001, ADR-003. Event nilai HPP dikonsumsi Accounting lewat ADR-005.
