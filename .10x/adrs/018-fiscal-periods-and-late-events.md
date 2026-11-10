# ADR-018: Periode akuntansi, tutup buku, dan event terlambat

**Status:** Accepted (2026-11-10)
**Feature:** m4-accounting
**Author:** 10x-Team (Architect + Staff Engineer)

## Context
Laporan bulan yang sudah ditutup tidak boleh berubah. Dokumen yang tanggalnya dipilih pengguna (tagihan, pembayaran, bukti kas, jurnal manual) bisa jatuh ke periode tertutup, dan event yang dibuat sebelum tutup bisa diproses sesudahnya. Pemilik memilih Q4 B: kunci + pengalihan, tanpa approval tambahan.

## Decision
1. `accounting.fiscal_periods` (year, month, status OPEN/CLOSED, closedAt/By, reopen history di audit). Periode dibuat otomatis (OPEN) saat pertama dibutuhkan.
2. **Dokumen baru:** modul pemilik dokumen memanggil `AccountingFacade.assertPeriodOpen(tx, companyId, date)` sebelum menyimpan; periode CLOSED → `ACC_PERIOD_CLOSED` (422). Dipakai oleh tagihan supplier (purchasing), pembayaran, bukti kas, jurnal manual.
3. **Event terlambat:** saat posting, bila periode tanggal jurnal CLOSED → tanggal jurnal = tanggal 1 periode OPEN berikutnya, `redirectedFrom = 'YYYY-MM'`, muncul di daftar "jurnal dialihkan" (Akuntan). Tidak ada approval; jurnal tidak pernah tertahan.
4. **Tutup:** hanya Manajer Keuangan, berurutan (periode sebelumnya harus CLOSED atau belum pernah dipakai), bila checklist hijau: outbox bersih s.d. akhir periode, Persediaan = nilai buku stok, Utang Usaha = Σ sisa AP. **Buka ulang:** wajib alasan, dicatat di audit; hanya periode CLOSED terakhir.
5. Penjagaan juga di DB: trigger menolak insert `journal_lines` untuk entri di periode CLOSED (kecuali jurnal yang dialihkan sudah bertanggal periode terbuka).

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Kunci keras, event terlambat FAILED sampai periode dibuka (Q4 A) | Paling ketat | Antrean jurnal macet | Ditolak pemilik |
| Hanya peringatan (Q4 C) | Luwes | Laporan lama berubah diam-diam | Tidak aman |
| Pengalihan dengan approval Akuntan (draf ACC-R04 lama) | Kontrol ketat | Jurnal menunggu manusia | Kasus langka; daftar periksa cukup |

## Consequences
### Positive
- Angka bulan tertutup stabil; outbox tidak pernah tersumbat karena periode.
### Negative
- Modul lain memanggil facade akuntansi untuk tanggal dokumen (dependensi kecil, satu arah).
### Risks
- Jam server vs zona waktu: semua tanggal periode dihitung dalam Asia/Jakarta.

## Dependencies
- ADR-017. Checklist M7 (shift kasir) dan M6 (DO) menambah butir tutup buku nanti.
