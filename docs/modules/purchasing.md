# Spek Modul: Purchasing

**Kode:** `purchasing` · **Status:** Stable (v0.4.0) · **Milestone:** M3 · **Terakhir diupdate:** 2026-11-10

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
| PUR-R03 | GR tidak boleh melebihi sisa qty PO + toleransi lebih-kirim supplier (default 0%) |
| PUR-R04 | Barang rusak saat diterima: ditolak (tidak masuk stok) atau masuk rak karantina (lalu retur/penyesuaian) |
| PUR-R05 | Invoice dicocokkan per baris ke GR. Selisih harga > 1% atau selisih qty → status `PENDING_APPROVAL` (Manajer Keuangan) |
| PUR-R06 | PO bisa ditutup manual walau belum diterima penuh (sisa dibatalkan, wajib alasan) |
| PUR-R07 | GR yang barangnya sudah keluar sebagian tidak bisa dibatalkan, gunakan retur pembelian |
| PUR-R08 | Diskon baris bertingkat sampai 3; barang bonus masuk stok dengan harga 0 (ADR-015) |
| PUR-R09 | Supplier PKP: PPN masukan tidak masuk harga pokok; non-PKP: masuk (ADR-015) |
| PUR-R10 | Satu tagihan boleh mencakup banyak GR/PO dari satu supplier; No. tagihan unik per supplier (ADR-016) |

## 11. Pertanyaan terbuka
| # | Pertanyaan | Pengaruh ke |
|---|---|---|
| 1 | ~~Diskon bertingkat/bonus?~~ Terjawab M3: ya (ADR-015) | – |
| 2 | Apakah ada uang muka (DP) ke pabrik? | AP |
| 3 | Apakah ongkos kirim dari pabrik dibebankan ke HPP? | Landed cost |
