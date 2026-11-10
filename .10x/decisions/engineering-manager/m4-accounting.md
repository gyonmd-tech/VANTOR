# EM — M4 (2026-11-10)
1. Schema `accounting` + migrasi + trigger keseimbangan/periode; kontrak Zod; izin, peran, format, aturan approval, COA seed (SAK EP) & pemetaan
2. Domain murni + unit test (aturan posting, periode, alokasi, laporan)
3. PostingService + AccountingEventHandler + facade baca purchasing/inventory + replay (CLI & endpoint)
4. Periode: assertPeriodOpen (dipakai purchasing), pengalihan, checklist, tutup/buka
5. AP: ap_items, daftar jatuh tempo, umur utang
6. Pembayaran supplier (PAY) + approval + markInvoicePaid
7. Rekening & bukti kas/bank (CB) + approval ≥ 5 jt + buku kas/bank
8. Jurnal manual (JV) + approval + jurnal pembalik; COA & pemetaan (CRUD)
9. Laporan: buku besar, neraca saldo, L/R, neraca, arus kas, per cabang/perbandingan, ekspor
10. Web: menu Keuangan (jatuh tempo, pembayaran, kas/bank, jurnal, COA, periode, laporan) + strip dashboard
11. Integration + E2E + `seed-accounting` (Python), replay di dev, state & rilis v0.5.0
