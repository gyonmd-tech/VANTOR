# Spek Modul: Distribusi

**Kode:** `distribution` · **Status:** Draft · **Milestone:** M6 · **Terakhir diupdate:** 2026-11-08

> Mengubah SO terkonfirmasi menjadi barang yang sampai di pelanggan: picking, packing, surat jalan, perjalanan armada, dan bukti terima.

---

## 1. Scope
| Masuk v1 | Tidak masuk v1 |
|---|---|
| Pick list gabungan beberapa SO, urut lokasi rak | Optimasi rute otomatis |
| Surat jalan (DO) + cetak | Pelacakan GPS real-time |
| Trip: armada, sopir, kenek, urutan drop | Biaya trip (BBM, tol) yang detail, cukup catatan |
| Halaman sopir `/driver`: daftar drop, konfirmasi, foto, terima sebagian/tolak | Tanda tangan digital rumit (cukup foto + nama) |
| Return-to-warehouse untuk barang ditolak | |
| Laporan ketepatan kirim & utilisasi armada | |

## 3. Status Trip & DO
```mermaid
stateDiagram-v2
    [*] --> PLANNED
    PLANNED --> DEPARTED: sopir berangkat (semua DO → IN_TRANSIT, stok keluar)
    DEPARTED --> COMPLETED: semua drop dikonfirmasi & armada kembali
    COMPLETED --> [*]
```

## 4. Aturan bisnis
| ID | Aturan |
|---|---|
| DST-R01 | DO hanya dari SO `CONFIRMED` dengan barang sudah `PICKED` |
| DST-R02 | Kapasitas armada (kg/m³ atau jumlah dus) diperingatkan jika terlampaui |
| DST-R03 | Stok keluar saat trip `DEPARTED`, bukan saat DO dibuat |
| DST-R04 | Drop `PARTIAL`/`REJECTED` wajib alasan. Sisa barang otomatis menjadi return-to-warehouse saat trip selesai |
| DST-R05 | Faktur dibuat otomatis setelah drop dikonfirmasi |

## 11. Pertanyaan terbuka
| # | Pertanyaan | Pengaruh ke |
|---|---|---|
| 1 | Apakah sopir menerima pembayaran tunai (COD) dari pelanggan? | Kas sopir & setoran |
| 2 | Apakah satu trip bisa sekaligus membawa transfer ke toko? | Integrasi Inventory transfer |
