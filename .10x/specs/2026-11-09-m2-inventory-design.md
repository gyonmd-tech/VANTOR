# Spec: M2 — Inventory

**Tanggal:** 2026-11-09 · **Status:** Disetujui pemilik (2026-11-09) · **Feature slug:** `m2-inventory`
**Keputusan brainstorm:** Q1 gudang tidak boleh minus, toko boleh minus sementara (+ laporan pengecualian); Q2 transfer bisa diminta toko atau dikirim langsung DC; Q3 opname mengunci per rak.
**Dasar:** ADR-004 (stock ledger append-only, moving average, facade sinkron), ADR-013, ADR-014, `docs/modules/inventory.md`.

## Scope
| # | Fitur | Isi |
|---|---|---|
| C1 | Mesin stok | `stock_movements` (append-only) + `stock_balances` (produk × lokasi × batch) + `batches` + `product_costs`; `InventoryFacade.receive/issue/transfer/adjust` untuk modul lain (M3/M6/M7) |
| C2 | Aturan gudang | Gudang (cabang WAREHOUSE/OFFICE): tidak boleh minus, batch wajib untuk produk "lacak batch", keluar FEFO. Toko (cabang STORE): boleh minus, tanpa batch (ED terdekat disimpan sebagai info di transfer) |
| C3 | Harga pokok | Rata-rata bergerak per produk per perusahaan; diperbarui oleh barang masuk berbiaya (stok awal; penerimaan pembelian di M3) |
| C4 | Stok awal | Importer Data Hub `stocks` (gudang, lokasi, produk, satuan, qty, batch, ED, harga pokok); idempoten |
| C5 | Transfer | REQUESTED → APPROVED → SHIPPED (stok ke lokasi TRANSIT tujuan) → RECEIVED / RECEIVED_WITH_VARIANCE; atau DC membuat langsung (APPROVED); REJECTED/CANCELLED sebelum kirim. Selisih terima → penyesuaian (approval ADJ) |
| C6 | Stock opname | Sesi per gudang + rak → kunci rak → snapshot → hitung (scan) → ajukan → penyesuaian selisih (approval ADJ) → POSTED & buka kunci; ditolak → kembali hitung |
| C7 | Penyesuaian | Alasan RUSAK/HILANG/KEDALUWARSA/SELISIH/LAINNYA → approval ADJ (M1a) → posting otomatis saat disetujui (event) |
| C8 | Laporan | Stok per gudang/rak/batch (+nilai bagi yang berizin), kartu stok, mendekati kedaluwarsa, pengecualian (stok minus toko, batch lewat ED) |
| C9 | Titik pesan ulang | Min/max per produk per gudang (UI + importer `reorder`); daftar "perlu dipesan" |
| C10 | UI | Menu Inventory: Stok, Kartu stok, Transfer, Opname, Penyesuaian, Pengecualian, Titik pesan ulang; transfer-terima & opname ramah HP |
| C11 | Event | `inventory.StockPosted` bernilai per dokumen (dasar jurnal M4) |

## Aturan bisnis
| ID | Aturan |
|---|---|
| INV-R01 | Saldo di gudang (non-toko) tidak boleh < 0; di toko boleh < 0 dan tampil di Pengecualian |
| INV-R02 | Semua qty dalam satuan dasar; dokumen menyimpan satuan & faktor input |
| INV-R03 | Rata-rata hanya berubah oleh barang masuk berbiaya; keluar & pindah memakai rata-rata saat itu |
| INV-R04 | Batch lewat ED tidak dialokasikan FEFO otomatis |
| INV-R05 | Rak yang sedang dihitung tidak bisa menerima/mengeluarkan stok |
| INV-R06 | Transfer: stok asal berkurang saat SHIPPED; tujuan bertambah saat diterima; selisih wajib catatan |
| INV-R07 | Penyesuaian & selisih opname/transfer melalui approval ADJ (Kepala Gudang; + Manajer Operasional ≥ Rp 1 jt) |
| INV-R08 | Stok awal hanya untuk kombinasi produk × lokasi × batch yang belum punya pergerakan lain |
| INV-R09 | Lokasi TRANSIT dikelola sistem (satu per gudang), tidak bisa dipakai manual |

## Kriteria terima
- Stok awal 800 produk masuk lewat Data Hub; impor ulang = tidak berubah.
- Transfer DC → toko: FEFO memilih batch ED terdekat; stok "dalam perjalanan" terlihat; terima sebagian → penyesuaian selisih menunggu approval.
- Kasir/penjualan (lewat facade) di toko boleh membuat stok minus dan muncul di Pengecualian; di DC ditolak.
- Opname: rak terkunci menolak pergerakan; selisih Rp ≥ 1 jt butuh 2 level approval; setelah disetujui saldo = hasil hitung.
- Invarian I2 (Σ pergerakan = saldo) dan I3 (gudang ≥ 0) lulus setelah semua test.
