# Spek Modul: Accounting

**Kode:** `accounting` · **Status:** Draft · **Milestone:** M4 · **Terakhir diupdate:** 2026-11-08
**ADR terkait:** ADR-004, ADR-005

> Buku besar perusahaan. Hampir semua jurnal dibuat **otomatis** dari event modul operasional. Modul ini juga mengelola utang/piutang, kas & bank, periode, dan laporan keuangan. Matriks posting ada di [Alur Bisnis §7](../foundation/04-alur-bisnis.md#7-matriks-posting-otomatis-ringkas) dan COA di [Model Data §5](../foundation/06-model-data.md#5-akuntansi--aturan-posting).

---

## 1. Scope
| Masuk v1 | Tidak masuk v1 |
|---|---|
| COA berjenjang + mapping akun default | Pusat biaya / dimensi analitik lanjutan |
| Posting otomatis dari event (idempoten) | Aset tetap & penyusutan |
| Jurnal manual + approval, jurnal pembalik | Budget |
| AP & AR sub-ledger, umur utang/piutang | Multi-mata uang |
| Pembayaran supplier, penerimaan pelanggan, kas/bank | Rekonsiliasi bank otomatis (import mutasi) |
| Periode buka/tutup + checklist tutup buku | Konsolidasi |
| Buku besar, neraca saldo, L/R, neraca, arus kas sederhana | Laporan pajak |

## 4. Aturan bisnis
| ID | Aturan |
|---|---|
| ACC-R01 | Setiap jurnal seimbang (debit = kredit), dicek di domain dan database |
| ACC-R02 | Jurnal otomatis tidak bisa diedit atau dihapus. Koreksi lewat pembatalan dokumen sumber (yang menghasilkan jurnal pembalik) |
| ACC-R03 | Satu event = maksimal satu jurnal (`source_event_id` unik) |
| ACC-R04 | Transaksi bertanggal di periode `CLOSED` ditolak, termasuk event yang terlambat diproses (dialihkan ke periode terbuka berikutnya dengan catatan, dan wajib persetujuan Akuntan) |
| ACC-R05 | Tutup periode hanya jika checklist [Alur Bisnis §6](../foundation/04-alur-bisnis.md#6-tutup-periode-bulanan) terpenuhi |
| ACC-R06 | Hanya akun `is_postable` (akun daun) yang bisa menerima jurnal |
| ACC-R07 | Jurnal manual wajib approval selain oleh pembuatnya |

## 11. Pertanyaan terbuka
| # | Pertanyaan | Pengaruh ke |
|---|---|---|
| 1 | Standar akuntansi acuan: SAK EMKM atau SAK ETAP/SAK EP? | COA & laporan |
| 2 | Apakah perlu laporan per cabang (L/R per toko)? | Dimensi `branch_id` di journal line (sudah disiapkan) |
| 3 | Bagaimana perlakuan event yang tanggalnya di periode tertutup? | ACC-R04 |
