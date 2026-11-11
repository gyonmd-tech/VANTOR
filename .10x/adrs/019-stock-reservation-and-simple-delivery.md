# ADR-019: Reservasi stok per batch & surat jalan sederhana sebelum M6

**Status:** Accepted (2026-11-11) · **Feature:** m5-sales · **Author:** 10x-Team (Architect + Staff Engineer)

## Context
SO grosir harus mengunci stok saat terkonfirmasi (foundation/04 §2) dan faktur dibuat dari qty yang diterima pelanggan. Modul Distribusi (pick list, trip, sopir) baru di M6, tetapi pemilik memilih (Q1 A) agar barang keluar & faktur sudah berjalan di M5. `stock_balances.qty_reserved` ada sejak M2 tapi belum dipakai; alokasi FEFO belum memperhitungkannya.

## Decision
1. **Reservasi per batch & rak.** `InventoryFacade.reserve(tx, actor, {warehouseId, items})` memakai alokasi FEFO yang sama dengan pengeluaran, menaikkan `qty_reserved` pada saldo terpilih, dan mengembalikan *picks* (rak, batch, qty). Modul pemilik dokumen menyimpan picks (`sales.so_reservations`). `release(picks)` menurunkan `qty_reserved`. `issueReserved(source, picks)` = `issueExact` + turunkan `qty_reserved` dalam satu transaksi.
2. **Stok tersedia = fisik − dipesan.** Alokasi FEFO (transfer, reservasi baru) hanya memakai `qty_on_hand − qty_reserved`. CHECK baru: `qty_reserved` ≥ 0 dan ≤ `qty_on_hand` untuk gudang. Penyesuaian/opname yang membuat fisik < dipesan ditolak (`INV_RESERVED_STOCK`).
3. **SO hanya dari gudang jenis WAREHOUSE** di v1 (toko boleh minus, tanpa batch — tidak cocok untuk reservasi). Pengambilan grosir di toko → parking lot.
4. **DO sederhana:** DRAFT → (berangkat) IN_TRANSIT → DELIVERED / PARTIAL / REJECTED. Berangkat memanggil `issueReserved` (movement `DO`, sumber DELIVERY). Konfirmasi terima: qty ditolak masuk kembali (`receive`, movement `RTW`, harga pokok = biaya saat keluar) ke rak staging. Faktur dibuat di transaksi konfirmasi yang sama.
5. M6 menambahkan pick list, trip, dan halaman sopir **di atas** DO ini (status & transisi sama).

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Reservasi per produk×gudang (tanpa batch) | Sederhana | FEFO baru dipilih saat berangkat; batch bisa diambil dokumen lain | Spec meminta reservasi FEFO |
| Tanpa reservasi, cek stok saat berangkat | Paling sederhana | SO terkonfirmasi bisa tidak terpenuhi | Merusak janji ke pelanggan |
| Faktur dari SO (Q1 B) | Cepat | Tidak ada terima sebagian | Ditolak pemilik |

## Consequences
- (+) Stok tersedia akurat untuk sales, transfer, dan dashboard; M6 tinggal menambah lapisan.
- (−) StockEngine & facade berubah (alokasi memperhitungkan reservasi) — semua test M2/M3 harus tetap lulus.
- Risiko: reservasi menggantung bila SO tidak ditutup → daftar "SO terkonfirmasi > 14 hari" di dashboard; tutup SO melepas reservasi.

## Dependencies
ADR-004/013/014 (stok), ADR-017 (posting DO/RTW → HPP).
