# Spec: M1b — Master Data & Data Hub

**Tanggal:** 2026-11-09 · **Status:** Disetujui pemilik (2026-11-09) · **Feature slug:** `m1b-master-data-hub`
**Sumber keputusan:** `docs/modules/core.md` §11 (harga beda saluran & cabang; banyak alamat) + brainstorm M1b: Q1 harga bertanggal berlaku, Q2 Excel + CSV, Q3 impor semua-atau-tidak.

## Scope
| # | Fitur | Isi |
|---|---|---|
| B1 | Kategori & merek | Tabel berkode; teks kategori produk lama dimigrasikan |
| B2 | Satuan bertingkat | `product_uoms`: satuan dasar (faktor 1) + satuan lain dengan faktor; default beli/jual |
| B3 | Barcode | Banyak barcode per produk, terikat ke satuan; unik per perusahaan; barcode lama dimigrasikan |
| B4 | Mitra | `partners` (pelanggan dan/atau supplier) + profil pelanggan (kelas, daftar harga, limit kredit, termin) + profil supplier (termin, lead time) |
| B5 | Alamat | Banyak alamat per mitra, tepat satu utama per mitra |
| B6 | Daftar harga | RETAIL, GROSIR-1, GROSIR-2; item = produk + satuan + cabang (opsional) + min qty + harga + **tanggal berlaku**; harga retail lama dimigrasikan |
| B7 | Resolusi harga | `PricingFacade.resolve()` untuk modul Sales/POS (M5/M7) |
| B8 | Data Hub | Template Excel → unggah .xlsx/.csv → pratinjau per baris (Baru/Diubah/Tidak berubah/Error) → simpan semua-atau-tidak → riwayat; ekspor .xlsx/.csv. Jenis: produk, mitra, alamat, harga |
| B9 | UI | Administrasi → Master data (Kategori & merek, Mitra, Daftar harga), Data Hub; produk: kategori/merek, satuan & barcode, harga berlaku |
| B10 | Data dummy | Generator Python → file Excel → diimpor lewat Data Hub API |

## Aturan bisnis baru
| ID | Aturan |
|---|---|
| CORE-R17 | Satuan dasar produk punya faktor 1 dan tidak bisa dihapus; faktor satuan lain > 1 (CORE-R03) |
| CORE-R18 | Barcode unik per perusahaan dan terikat ke satu satuan produk yang ada |
| CORE-R19 | Setiap mitra minimal pelanggan atau supplier; pelanggan dengan alamat → tepat satu alamat utama |
| CORE-R20 | Harga yang **sudah berlaku sebelum hari ini** tidak bisa diubah (riwayat terjaga) — buat harga baru bertanggal hari ini atau nanti |
| CORE-R21 | Resolusi harga pada tanggal D: item dengan `valid_from ≤ D` dan versi terbaru per kunci; harga cabang mengalahkan harga umum; dari tingkat `min_qty ≤ qty`, ambil tingkat tertinggi |
| CORE-R22 | Impor semua-atau-tidak: simpan ditolak bila ada baris Error; saat simpan, rencana dihitung ulang — bila berbeda dari pratinjau, simpan ditolak (unggah ulang) |
| CORE-R23 | Batas impor: 5 MB / 5.000 baris per file; kode ganda dalam satu file = Error |

## Kriteria terima
- Produk lama (M0/M1a) tetap tampil dengan kategori, barcode, dan harga retail yang sama setelah migrasi.
- Resolusi harga: harga cabang mengalahkan umum; harga terjadwal besok belum dipakai hari ini; 10 DUS memakai tingkat min-qty 10 bila ada.
- Impor 1 file dengan 1 baris error → tombol simpan terkunci; setelah diperbaiki, semua baris tersimpan dalam satu transaksi; audit mencatat impor.
- Template Excel dari sistem bisa langsung diunggah kembali (round-trip) tanpa error format (barcode panjang & kode bernol depan aman).
- Data dummy ± 800 produk / 300 pelanggan / 12 supplier masuk lewat Data Hub tanpa error.
