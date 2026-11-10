# Spec: M4 — Accounting

**Tanggal:** 2026-11-10 · **Status:** Disetujui pemilik ("Setuju, kerjakan") · **Feature slug:** `m4-accounting`
**Keputusan brainstorm:** Q1 **B** stok awal M2 = jurnal saldo awal, lalu semua event lama diputar ulang dengan tanggal aslinya; Q2 **B** bukti pembayaran per supplier untuk banyak tagihan + approval Manajer Keuangan + daftar jatuh tempo; Q3 **B** cabang di setiap baris jurnal, laporan per cabang/perbandingan, tanpa alokasi biaya HO; Q4 **B** periode tertutup menolak dokumen baru, event terlambat dialihkan ke periode terbuka berikutnya + daftar periksa Akuntan, buka ulang oleh Manajer Keuangan; Q5 **B** bukti kas masuk/keluar/transfer + buku kas/bank, approval ≥ Rp 5 jt.
**Dasar:** docs/modules/accounting.md, foundation/04 §6–7, foundation/06 §5, ADR-004/005/014/016, ADR-017, ADR-018. Acuan standar: **SAK EP** (pengganti SAK ETAP, berlaku 2025).

## Scope
| # | Fitur | Isi |
|---|---|---|
| C1 | Modul & data | Modul baru `accounting`, schema PostgreSQL `accounting`: accounts, account_mappings, fiscal_periods, journal_entries (+lines), cash_accounts, supplier_payments (+allocations), cash_vouchers (+lines), ap_items. Facade publik: `AccountingFacade.assertPeriodOpen(tx, companyId, date)` |
| C2 | COA & pemetaan | COA berjenjang (≈ 45 akun seed, SAK EP), hanya akun daun (`isPostable`) yang menerima jurnal. Pemetaan kunci → akun: INVENTORY, GRNI, AP, VAT_IN, PRICE_VARIANCE, STOCK_VARIANCE, OPENING_EQUITY, BANK_FEE, PURCHASE_DISCOUNT. Admin akuntansi bisa menambah akun & mengubah pemetaan |
| C3 | Mesin posting | Handler outbox: event → aturan posting → satu jurnal seimbang (`sourceEventId` unik). Matriks di ADR-017. Cabang per baris dari gudang dokumen. Event yang gagal dijurnal → FAILED di outbox (terlihat di checklist) |
| C4 | Pemutar ulang | `pnpm --filter @vantor/api accounting:replay` (juga endpoint admin): semua event PROCESSED bertipe yang dijurnal, urut waktu, lewat mesin posting yang sama, dengan tanggal asli. Idempoten |
| C5 | Utang (AP) | Sub-ledger `ap_items` per tagihan (jumlah, terbayar, sisa, jatuh tempo) dibuat saat jurnal tagihan; nota debit dari retur setelah ditagih mengurangi sisa. Daftar jatuh tempo (lewat, ≤ 7 hari, bulan ini, nanti) & umur utang per supplier |
| C6 | Pembayaran supplier | Bukti PAY: supplier, rekening kas/bank, tanggal, ref transfer, alokasi ke banyak tagihan (penuh/sebagian), biaya transfer, potongan. DRAFT → MENUNGGU APPROVAL (docType PAY, Manajer Keuangan) → POSTED / DITOLAK (kembali DRAFT). Posting: jurnal + kurangi sisa ap_items, tagihan → PAID bila sisa 0 (lewat `PurchasingFacade.markInvoicePaid`) |
| C7 | Kas/bank | Rekening kas/bank (akun daun + cabang). Bukti CB: kas keluar / kas masuk (baris akun lawan + cabang + keterangan) / transfer antar rekening. Approval docType CB ≥ Rp 5 jt (Manajer Keuangan); di bawahnya langsung POSTED. Buku kas/bank per rekening dengan saldo berjalan |
| C8 | Jurnal manual | JV: baris debit/kredit akun daun + cabang, wajib seimbang; approval docType JV oleh orang selain pembuat (Manajer Keuangan). Jurnal pembalik dari jurnal POSTED mana pun (manual). Jurnal otomatis tidak bisa diubah |
| C9 | Periode | Periode bulanan dibuat otomatis saat dibutuhkan. Checklist tutup: (1) tidak ada event outbox PENDING/FAILED bertanggal ≤ akhir periode, (2) Persediaan buku besar = nilai buku stok, (3) Utang Usaha = Σ sisa ap_items, (4) GRNI terbuka ditampilkan (info), (5) dokumen keuangan DRAFT/menunggu di periode itu. Tutup (Manajer Keuangan) bila 1–3 hijau; buka ulang wajib alasan (audit). Daftar "jurnal dialihkan" |
| C10 | Laporan | Buku besar per akun (saldo awal, mutasi, saldo berjalan), neraca saldo, laba/rugi, neraca (SAK EP), arus kas sederhana (dari buku kas/bank per kategori akun lawan). Filter periode & cabang; mode perbandingan antar cabang. Ekspor Excel |
| C11 | Dashboard | Strip Keuangan: utang jatuh tempo ≤ 7 hari & lewat, saldo kas/bank, laba bulan berjalan, bukti menunggu approval |
| C12 | Data dummy | Python `uv run seed-accounting`: rekening kas/bank, setoran modal, biaya operasional beberapa bulan (listrik, sewa, gaji, BBM, ATK) per cabang, pembayaran sebagian tagihan supplier |

## Aturan bisnis
| ID | Aturan |
|---|---|
| ACC-R01 | Setiap jurnal seimbang (debit = kredit), dicek di domain dan dengan constraint trigger saat commit |
| ACC-R02 | Jurnal otomatis tidak bisa diubah/dihapus; koreksi lewat dokumen sumber atau jurnal manual |
| ACC-R03 | Satu event = maksimal satu jurnal (`source_event_id` unik) |
| ACC-R04 | Dokumen baru bertanggal di periode CLOSED ditolak (`ACC_PERIOD_CLOSED`). Event terlambat untuk periode CLOSED dijurnal di tanggal 1 periode terbuka berikutnya dengan `redirectedFrom` dan masuk daftar periksa Akuntan |
| ACC-R05 | Tutup periode hanya bila checklist 1–3 hijau; periode sebelumnya harus sudah tertutup lebih dulu |
| ACC-R06 | Hanya akun daun aktif yang menerima jurnal; akun yang sudah dipakai tidak bisa dihapus/diubah tipenya |
| ACC-R07 | Jurnal manual & bukti kas/bank disetujui orang selain pembuatnya |
| ACC-R08 | Alokasi pembayaran ≤ sisa tagihan; total bayar = Σ alokasi + biaya − potongan ≥ 0; semua tagihan milik supplier pembayaran |
| ACC-R09 | Transfer antar rekening: rekening asal ≠ tujuan; nilai > 0 |

## Izin & peran
| Izin | Peran (seed) |
|---|---|
| `accounting.report.view` | Akuntan, Manajer Keuangan, Direktur |
| `accounting.coa.manage` | Akuntan |
| `accounting.journal.manage` (jurnal manual) | Akuntan |
| `accounting.ap.view` | Akuntan, Staf Keuangan, Manajer Keuangan, Direktur |
| `accounting.payment.manage` | Staf Keuangan, Manajer Keuangan |
| `accounting.cash.manage` | Staf Keuangan, Akuntan |
| `accounting.period.manage` (tutup/buka) | Manajer Keuangan |
Peran baru: **ACCOUNTANT** (Akuntan), **FINANCE_STAFF** (Staf Keuangan). User demo `akuntan`, `staf.keuangan`. Aturan approval seed: PAY L1 Manajer Keuangan; CB L1 Manajer Keuangan ≥ 5 jt; JV L1 Manajer Keuangan. Format nomor: PAY (ada), CB, JU (jurnal otomatis `{TYPE}/{YYYY}/{MM}/{SEQ:6}`), JV (ada).

## Kriteria terima
- Setelah `accounting:replay` di DB dev: Persediaan buku besar per cabang = nilai buku stok per cabang; GRNI = nilai GR yang belum ditagih; Utang Usaha = Σ tagihan READY; replay kedua tidak menambah jurnal.
- GR → tagihan cocok → pembayaran 2 tagihan (1 sebagian) dengan biaya transfer Rp 6.500 disetujui → Utang Usaha turun, Bank turun, tagihan pertama PAID, kedua tetap READY dengan sisa.
- Tagihan 3% lebih mahal dari GR → selisih masuk Selisih Harga Beli.
- Kas keluar Rp 7 jt menunggu approval; Rp 2 jt langsung POSTED; buku kas menunjukkan saldo berjalan.
- Tutup Oktober: checklist hijau → CLOSED; tagihan bertanggal Oktober ditolak; event terlambat Oktober dialihkan ke 1 November dan muncul di daftar periksa; buka ulang wajib alasan.
- L/R per cabang dan neraca seimbang (Aset = Kewajiban + Ekuitas + laba berjalan).
