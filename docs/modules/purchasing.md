# Spek Modul: Purchasing

**Kode:** `purchasing` · **Status:** Draft · **Milestone:** M3 · **Terakhir diupdate:** 2026-11-08

> Mengelola pembelian dari pabrik: permintaan, pesanan, penerimaan barang, pencocokan tagihan, dan retur. Alur lengkapnya ada di [Alur Bisnis §1](../foundation/04-alur-bisnis.md#1-procure-to-pay-beli-sampai-bayar).

---

## 1. Scope
| Masuk v1 | Tidak masuk v1 |
|---|---|
| PR manual & dari saran reorder | Tender/RFQ multi-supplier |
| PO + approval bertingkat + PDF | Portal supplier |
| GR parsial, batch/ED, barang rusak | Inspeksi QC detail |
| Supplier invoice + 3-way match | Landed cost (ongkos kirim dialokasikan ke HPP), dicatat di parking lot |
| Retur pembelian | Kontrak harga jangka panjang |

## 4. Aturan bisnis
| ID | Aturan |
|---|---|
| PUR-R01 | PO hanya ke supplier aktif. Harga default dari harga beli terakhir |
| PUR-R02 | Approval PO: < Rp 50 jt → Manajer Operasional, ≥ Rp 50 jt → + Direktur |
| PUR-R03 | GR tidak boleh melebihi sisa qty PO (kecuali toleransi per supplier) |
| PUR-R04 | Barang rusak saat diterima dicatat di GR sebagai `rejected_qty` dan tidak masuk stok |
| PUR-R05 | Invoice dicocokkan per baris ke GR. Selisih harga > 1% atau selisih qty → status `NEEDS_APPROVAL` |
| PUR-R06 | PO bisa ditutup manual walau belum diterima penuh (sisa dibatalkan, wajib alasan) |
| PUR-R07 | GR yang barangnya sudah keluar sebagian tidak bisa dibatalkan, gunakan retur pembelian |

## 11. Pertanyaan terbuka
| # | Pertanyaan | Pengaruh ke |
|---|---|---|
| 1 | Apakah pabrik memberi diskon bertingkat/bonus barang (beli 10 gratis 1)? | Struktur baris PO & HPP |
| 2 | Apakah ada uang muka (DP) ke pabrik? | AP |
| 3 | Apakah ongkos kirim dari pabrik dibebankan ke HPP? | Landed cost |
