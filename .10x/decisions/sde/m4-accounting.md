# SDE — M4 Accounting (2026-11-10)

## Dibangun
- Modul `accounting` (schema `accounting`): COA (SAK EP, 61 akun seed), pemetaan kunci posting, periode, jurnal (+ baris dengan cabang, mitra), rekening kas/bank, sub-ledger AP, pembayaran supplier, bukti kas/bank, jurnal manual.
- Mesin posting (`domain/posting.ts` murni + `LedgerService` satu-satunya penulis buku besar) dan `EventPoster` yang dipakai handler outbox dan replay (`pnpm --filter @vantor/api accounting:replay`, juga `POST /accounting/replay`).
- `AccountingFacade.assertPeriodOpen` dipakai tagihan supplier (purchasing), pembayaran, bukti kas, jurnal manual.
- `PurchasingFacade` baru (rincian tagihan/retur untuk posting, status lunas tagihan); `InventoryFacade.ledgerValueByWarehouse` & `sourceValue`.
- Web: menu **Keuangan** (Utang & jatuh tempo, Pembayaran supplier, Kas & bank, Jurnal, Laporan keuangan, Periode & tutup buku, Daftar akun) + strip Keuangan di dashboard.
- Python `uv run seed-accounting`: setoran modal, isi kas toko, biaya operasional 3 bulan per cabang (51 bukti), pembayaran supplier.

## Penyimpangan dari rencana
- Ekspor laporan berupa **CSV** (dibuka Excel, `;` + BOM, aman dari formula injection), bukan .xlsx — cukup untuk prototipe, tanpa dependensi baru.
- Bagian retur yang sudah ditagih disimpan saat posting retur (`purchase_return_lines.qty_invoiced_part`) agar replay deterministik.
- Kolom laporan per cabang hanya untuk cabang yang punya saldo (cabang uji E2E tidak ikut).

## Utang teknis
- TD-19: replay memproses event satu per satu dalam transaksi masing-masing (cukup untuk ratusan–ribuan event; untuk 12 bulan simulasi M8 perlu batch).
- TD-20: belum ada jurnal penutup akhir tahun (laba berjalan dihitung dari semua L/R s.d. tanggal neraca).
- TD-21: E2E M4 lama (± 4 menit) karena kompilasi pertama 7 rute baru di dev server.
