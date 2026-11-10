# ADR-016: Penerimaan dengan toleransi & karantina, dan 3-way match tagihan

**Status:** Proposed (2026-11-10)
**Date:** 2026-11-10
**Feature:** m3-purchasing
**Author:** 10x-Team (Architect + Staff Engineer)

## Context
Pabrik kadang mengirim sedikit lebih (pembulatan palet) dan ada barang rusak saat bongkar (Q3). Tagihan pabrik sering menggabungkan beberapa pengiriman dan bisa berbeda harga/qty dari PO (Q4). Pembayaran (AP) baru di M4, tetapi M4 butuh tagihan yang sudah tervalidasi.

## Decision
1. **Toleransi lebih-kirim per supplier**: kolom `over_receipt_pct` di `core.supplier_profiles` (default 0, maks. 10). Batas per baris GR: `sisa × (1 + toleransi)`.
2. **Barang rusak** per baris GR: `rejected_qty` (ditolak di tempat, tidak masuk stok, tidak ditagih) dan `quarantine_qty` (masuk rak `QUARANTINE` gudang tujuan, berbiaya seperti baris berbayar). Keluar dari karantina hanya lewat retur pembelian (PRT) atau penyesuaian stok (M2). FEFO sudah melewati rak karantina.
3. **Qty yang boleh ditagih** per baris GR = diterima (termasuk karantina, tanpa bonus & ditolak) − diretur − sudah ditagih.
4. **3-way match per baris tagihan** terhadap baris GR dan baris PO-nya: harga bersih tagihan beda > 1% dari harga bersih PO, atau qty > boleh ditagih → baris **tidak cocok**. Tagihan dengan baris tidak cocok diajukan ke mesin approval (docType `PI`, aturan seed: Manajer Keuangan); semua cocok → `SIAP BAYAR` langsung.
5. Satu tagihan = satu supplier; boleh banyak GR/PO. Nomor tagihan supplier unik per supplier. Jatuh tempo = tanggal tagihan + `payment_term_days` supplier (bisa diubah, tercatat di audit).
6. Posting lewat event approval seperti ADR-014: handler modul purchasing untuk docType PO / PRT / PI, idempoten.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Tanpa toleransi | Ketat | Gudang menolak kelebihan kecil yang wajar | Pemilik memilih toleransi per supplier |
| Barang rusak langsung jadi penyesuaian | Sederhana | Nilai hilang padahal bisa diklaim ke pabrik | Karantina menjaga hak retur |
| Match di tingkat dokumen (total saja) | Cepat | Selisih per barang tidak terlihat | Per baris memberi alasan yang jelas ke penyetuju |

## Consequences
- M4 cukup membaca tagihan `SIAP BAYAR` untuk utang usaha.
- Stok karantina terlihat di laporan stok & pengecualian; perlu kebiasaan menindaklanjuti.

## Dependencies
ADR-004, ADR-010, ADR-013, ADR-014, ADR-015.
