# ADR-026: Pembayaran kasir lewat akun perantara dan jurnal ringkas per sesi laci

**Status:** Accepted (2026-11-12) · **Feature:** m7-pos · **Author:** 10x-Team (Architect + Staff Engineer)

## Context
Pemilik memilih (Q3 C) banyak metode bayar dengan penyelesaian per penyedia + MDR + voucher, (Q2 C) bon pelanggan grosir, dan (Q4 C) sesi laci per kasir dengan cash drop, kas kecil, dan setoran. Alur bisnis meminta jurnal kasir diringkas per shift (POS-R06). Dana QRIS/debit cair H+1 dikurangi MDR; mencatatnya langsung ke bank membuat saldo bank salah. COA M4 sudah menyiapkan 1-1150 "Kas Dalam Perjalanan Kasir", 1-1350 "Piutang EDC/QRIS", dan rekening Kas Toko per toko (KAS-BKS/CBT/TMB, 1-1100.02–04).

## Decision
1. **Akun yang dipakai** (dimensi cabang di setiap baris jurnal = toko):
   - **Kas Laci** = 1-1150 (kunci `DRAWER_CASH`): uang di laci kasir selama sesi.
   - **Kas Brankas Toko** = rekening kas toko yang sudah ada (kind CASH, cabang = toko): tujuan cash drop, asal setoran.
   - **Piutang EDC/QRIS** = 1-1350 (kunci `CARD_RECEIVABLE`); rincian per penyedia ada di sub-ledger modul POS (pembayaran struk − pencairan), bukan akun turunan.
   - **Utang Voucher** = 2-1600 baru (`VOUCHER_LIABILITY`); **Beban MDR** = 6-1900 baru (`MDR_FEE`); **Penjualan Retail** 4-1200 (`SALES_RETAIL`); retur ke 4-1900 (`SALES_RETURN`); kas kecil ke beban toko (`STORE_SUPPLIES` 6-1600, `STORE_UTILITIES` 6-1300, `STORE_TRANSPORT` 6-1400, `STORE_OTHER` 8-1900).
2. **Jurnal ringkas per sesi laci** saat sesi ditutup lewat `AccountingFacade.postDocument` (sumber `POS_SESSION`, unik per sesi): penjualan & retur per akun, PPN keluaran, HPP dari movement POS/PRN sesi itu (movement stok POS/PRN tidak menjurnal sendiri — `stockJournal` melewatinya), selisih laci, cash drop (Dr Kas Brankas / Cr Kas Laci), kas kecil. Struk tetap tersimpan rinci.
3. **Bon** = item piutang M5 (`sales.ar_items`, kind INVOICE, sumber = struk POS, jatuh tempo = termin pelanggan) dibuat lewat `SalesFacade` dalam transaksi struk — faktur M5 tidak dipakai karena terikat SO & surat jalan. Cek limit & tunggakan memakai perhitungan M5 (PIN toleransi). Pelunasan & umur piutang membaca `ar_items` sehingga langsung berlaku. Jurnalnya ikut ringkasan sesi (Dr Piutang Usaha per pelanggan); retur barang bon → nota kredit (`CREDIT_NOTE`) + Cr Piutang di ringkasan sesi. Penjualan dengan pelanggan grosir masuk Penjualan Grosir (4-1100), tanpa pelanggan → Penjualan Retail (4-1200).
4. **Modal laci**: saat sesi dibuka, Dr Kas Laci / Cr Kas Brankas Toko (modal); saat sesi ditutup, seluruh uang yang dihitung pindah balik (Dr Kas Brankas / Cr Kas Laci) — serah-terima = tutup + buka, uangnya tetap di laci secara fisik. Akibatnya saldo Kas Laci di buku besar = jumlah modal sesi yang masih terbuka.
5. **Voucher** diterbitkan dari refund (Dr Retur & Potongan Penjualan / Cr Utang Voucher, di ringkasan sesi) — penjualan voucher → parking lot; dipakai sebagai alat bayar (Dr Utang Voucher). Sisa voucher aktif = saldo Utang Voucher (checklist).
6. **Pencairan** (`pos.provider_settlements`, sumber `POS_SETTLEMENT`): penyedia + rentang tanggal transaksi → dana diterima ke rekening bank; MDR = tarif × nilai; Dr Bank + Dr Beban MDR / Cr Piutang EDC/QRIS; sisa selisih wajib alasan (ke Beban MDR bila kurang).
7. **Setoran toko** (`pos.store_deposits`, sumber `POS_DEPOSIT`): Dr Bank / Cr Kas Brankas Toko, selisih → Selisih Kas.

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Jurnal per struk | Paling rinci | Buku besar membengkak (± 750 struk/hari) | Ditolak sejak alur bisnis |
| Non-tunai langsung ke bank | Sederhana | Saldo bank salah sampai cair, MDR tidak terlihat | Pemilik memilih C |
| Akun turunan per toko/penyedia (1-1150.nn, 1-1350.nn) | Neraca saldo langsung per toko/penyedia | Akun berlipat; cabang sudah jadi dimensi jurnal | Cabang + sub-ledger POS cukup |
| Ringkas per hari terminal | Lebih sedikit jurnal | Selisih tidak bisa diatribusikan ke kasir | Sesi laci = tanggung jawab per kasir |

## Consequences
- (+) Bank selalu uang nyata; uang di laci, brankas, dan penyedia terlihat per toko/penyedia; selisih per kasir; akun baru hanya dua.
- (−) Sampai sesi ditutup, Persediaan di buku besar lebih tinggi dari buku stok (HPP belum dijurnal) dan Piutang Usaha lebih rendah dari sub-ledger (bon belum dijurnal) — checklist tutup buku menyebut sesi yang masih terbuka.
- Checklist M4 baru: Kas Laci (1-1150) = modal sesi yang masih terbuka; Piutang EDC/QRIS = belum dicairkan; Utang Voucher = sisa voucher aktif.
