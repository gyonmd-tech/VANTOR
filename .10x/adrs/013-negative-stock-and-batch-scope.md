# ADR-013: Stok minus per jenis gudang dan batch hanya di gudang pusat

**Status:** Accepted (2026-11-09)
**Date:** 2026-11-09
**Feature:** m2-inventory
**Author:** 10x-Team (Architect + DBA)

## Context
Pemilik memilih: gudang tidak boleh minus, toko boleh minus sementara (barang sudah di rak tapi penerimaan belum diinput). ADR-004 menyimpan saldo per produk × lokasi × batch. Stok minus tidak bisa dibagi ke batch, dan kasir tidak memindai batch di setiap penjualan.

## Decision
- **Jenis gudang diturunkan dari cabang:** cabang `STORE` → aturan toko; `WAREHOUSE`/`OFFICE` → aturan gudang.
- **Gudang:** saldo tidak boleh < 0 (cek di domain + CHECK di layanan); produk "lacak batch" wajib batch; pengeluaran memakai FEFO (ED terdekat, batch lewat ED dilewati).
- **Toko:** saldo **tanpa batch** (batch = nil UUID) dan boleh < 0. Saat transfer ke toko, batch dilepas; ED terdekat dari batch yang dikirim disimpan di baris transfer sebagai informasi.
- Stok minus toko tampil di laporan **Pengecualian**; penjualan saat minus memakai rata-rata harga pokok terakhir.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Batch di semua lokasi | ED per rak toko terlacak | Kasir harus memilih batch; minus tidak bisa dibagi batch | Bertentangan dengan Q1 dan kecepatan kasir |
| Tidak boleh minus di mana pun | Data selalu akurat | Kasir terblokir saat input terlambat | Pemilik memilih B |
| Batch "virtual" negatif di toko | Konsisten dengan model batch | Rekonsiliasi rumit | Kompleksitas tanpa nilai bisnis |

## Consequences
### Positive
- Kasir (M7) cukup produk + qty; FEFO tetap berlaku di DC tempat ED paling penting.
### Negative
- ED per rak toko tidak terlacak per unit (hanya ED terdekat per transfer).
### Risks
- Toko lupa input → minus menumpuk. Mitigasi: laporan Pengecualian + approval selisih.

## Dependencies
ADR-004. Dipakai POS (M7), Distribusi (M6).
