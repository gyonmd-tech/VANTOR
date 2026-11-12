# ADR-026: Pembayaran kasir lewat akun perantara dan jurnal ringkas per sesi laci

**Status:** Accepted (2026-11-12) · **Feature:** m7-pos · **Author:** 10x-Team (Architect + Staff Engineer)

## Context
Pemilik memilih (Q3 C) banyak metode bayar dengan penyelesaian per penyedia + MDR + voucher, (Q2 C) bon pelanggan grosir, dan (Q4 C) sesi laci per kasir dengan cash drop, kas kecil, dan setoran. Alur bisnis meminta jurnal kasir diringkas per shift (POS-R06). Dana QRIS/debit cair H+1 dikurangi MDR; mencatatnya langsung ke bank membuat saldo bank salah.

## Decision
1. **Rekening kas sistem** (pola ADR-020/024): per toko **Kas Laci Toko** (turunan akun yang sudah ada 1-1150 "Kas Dalam Perjalanan Kasir", 1-1150.nn) dan **Kas Brankas Toko** (1-1140.nn); per penyedia **Piutang EDC/QRIS** (1-1260.nn); satu akun **Utang Voucher** (2-1600).
2. **Jurnal ringkas per sesi laci** dibuat saat sesi ditutup lewat `AccountingFacade.postDocument` (sumber unik `pos-session:<id>`): penjualan & retur per akun, HPP dari movement POS/PRN sesi itu (movement stok tidak menjurnal sendiri — ditandai `journal_mode = SUMMARY`), selisih laci, cash drop, kas kecil. Struk tetap tersimpan rinci.
3. **Bon** = faktur M5 per transaksi lewat `SalesFacade.createPosInvoice` (cek limit & tunggakan di server; PIN toleransi); bagian bon tidak masuk ringkasan sesi.
4. **Voucher**: diterbitkan dari refund (Dr Retur & Potongan Penjualan / Cr Utang Voucher) — penjualan voucher → parking lot; dipakai sebagai alat bayar (Dr Utang Voucher). Sisa voucher aktif = saldo Utang Voucher (checklist).
5. **Pencairan** (`pos.provider_settlements`): pilih penyedia & tanggal transaksi → dana diterima; MDR = tarif × nilai; Dr Bank + Dr Beban MDR / Cr Piutang EDC/QRIS; sisa selisih wajib alasan.
6. **Setoran toko**: Dr Bank / Cr Kas Brankas Toko, selisih → Selisih Kas.

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Jurnal per struk | Paling rinci | Buku besar membengkak (± 750 struk/hari) | Ditolak sejak alur bisnis |
| Non-tunai langsung ke bank | Sederhana | Saldo bank salah sampai cair, MDR tidak terlihat | Pemilik memilih C |
| Ringkas per hari terminal | Lebih sedikit jurnal | Selisih tidak bisa diatribusikan ke kasir | Sesi laci = tanggung jawab per kasir |

## Consequences
- (+) Bank selalu uang nyata; uang di laci, brankas, dan penyedia terlihat per toko/penyedia; selisih per kasir.
- (−) Movement stok POS perlu mode ringkas (tidak menjurnal per movement) — event poster harus mengenali dan melewatinya.
- Akun dipakai ulang: 1-1150 Kas Dalam Perjalanan Kasir (induk Kas Laci per toko), 4-1200 Penjualan Retail, 4-1900 Retur & Potongan Penjualan, 2-1300 PPN Keluaran. Akun baru: 1-1140 Kas Brankas Toko (induk), 1-1260 Piutang EDC/QRIS (induk), 2-1600 Utang Voucher, 6-1900 Beban MDR & Administrasi Pembayaran.
