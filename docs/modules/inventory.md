# Spek Modul: Inventory / Warehouse

**Kode:** `inventory` · **Status:** Draft · **Milestone:** M2 · **Terakhir diupdate:** 2026-11-08
**ADR terkait:** ADR-004

> Sumber kebenaran tunggal untuk **stok fisik dan nilainya**. Modul lain tidak pernah mengubah stok secara langsung, melainkan memanggil facade Inventory (`receive`, `issue`, `reserve`, `transfer`).

---

## 1. Scope
| Masuk v1 | Tidak masuk v1 |
|---|---|
| Stock ledger & saldo per produk × lokasi × batch | Serial number per unit |
| Batch + kedaluwarsa, FEFO | Putaway otomatis berdasarkan slotting |
| Reservasi untuk SO | Cross-docking |
| Transfer antar gudang (dengan in-transit) | Wave picking lanjutan |
| Stock opname (cycle & penuh), penyesuaian | Scanner RF khusus (cukup HP + kamera/scanner USB) |
| Moving average cost | FIFO costing |
| Reorder point → saran PR | Forecast (di M8, Python) |

## 2. Facade publik (dipakai modul lain)
| Method | Dipanggil oleh | Efek |
|---|---|---|
| `receive(trx, lines)` | Purchasing (GR), Sales (retur), Transfer-in | + stok, update avg cost (khusus pembelian) |
| `issue(trx, lines)` | Distribusi (DO), POS, retur pembelian, transfer-out | − stok, mengembalikan HPP per baris |
| `reserve / release(trx, soLineId, ...)` | Sales | Mengubah `qty_reserved` |
| `getAvailable(productId, warehouseId)` | Sales, POS | Membaca stok tersedia |
| `allocateFefo(productId, warehouseId, qty)` | Sales, Distribusi | Daftar batch + qty |

## 4. Aturan bisnis
| ID | Aturan |
|---|---|
| INV-R01 | Stok tidak boleh negatif (default). Bisa diizinkan per lokasi toko lewat konfigurasi, dengan laporan pengecualian |
| INV-R02 | Semua qty disimpan dalam satuan dasar |
| INV-R03 | Avg cost hanya berubah oleh penerimaan pembelian (dan penyesuaian nilai). Retur penjualan masuk dengan HPP asal |
| INV-R04 | Batch yang sudah lewat ED tidak dialokasikan otomatis dan dipindah ke lokasi karantina lewat laporan |
| INV-R05 | Lokasi dalam sesi opname `COUNTING` tidak bisa menerima/mengeluarkan stok |
| INV-R06 | Transfer: stok asal berkurang saat `IN_TRANSIT`. Selisih penerimaan wajib berita acara |
| INV-R07 | Penyesuaian dengan nilai > Rp 1 jt butuh approval Manajer Operasional |

## 11. Pertanyaan terbuka
| # | Pertanyaan | Pengaruh ke |
|---|---|---|
| 1 | Apakah toko boleh menjual stok minus (barang ada di rak tapi belum tercatat)? | INV-R01 |
| 2 | Apakah semua produk dilacak per batch, atau hanya kategori makanan/minuman? | Kompleksitas GR & kasir |
| 3 | Siapa yang menentukan reorder point: manual per SKU atau hitungan otomatis? | M2 vs M8 |
