# ADR-024: Kas Sopir — uang jalan, tagihan, biaya, dan Tutup trip

**Status:** Accepted (2026-11-11) · **Feature:** m6-distribution · **Author:** 10x-Team (Architect + Staff Engineer)

## Context
Pemilik memilih (Q3 C) sopir menagih tunai/giro dan pelanggan COD wajib bayar, serta (Q6 C) uang jalan di muka, biaya dengan foto & approval, dan satu penyelesaian per trip. ADR-020 sudah punya pola Kas Salesman + setoran.

## Decision
1. **Kas Sopir** = rekening kas sistem per karyawan sopir (akun turunan 1-1170.nn "Kas Sopir — <nama>", dibuat otomatis), memakai mekanisme rekening kas sistem ADR-020.
2. **Tagihan sopir** memakai dokumen pelunasan M5 (RCV) dengan kolom baru `collector_employee_id` (salesman tetap `collector_id` user; CHECK: paling banyak satu terisi). Tunai → Kas Sopir, giro → rekening GIRO. COD: konfirmasi drop + RCV dalam satu transaksi.
3. **Uang jalan** dijurnal saat berangkat (Dr Kas Sopir / Cr rekening kantor yang dipilih saat trip dibuat) lewat `AccountingFacade.postDocument`.
4. **Biaya** disimpan per trip; ≥ batas → `ApprovalFacade.submit(TRIP_EXPENSE)` ke Manajer Operasional; diposting saat Tutup trip (Dr Beban Pengiriman per jenis / Cr Kas Sopir) hanya untuk yang sah.
5. **Tutup trip (DST-R11)** satu dokumen `trip_settlements`: wajib setor tunai = uang jalan − biaya sah + tagihan tunai; setor aktual → Dr rekening kantor / Cr Kas Sopir; kurang → Dr Piutang Karyawan (1-1180); lebih → Cr Pendapatan Lain-lain. Giro tidak lewat Kas Sopir (langsung ke rekening GIRO di RCV).
6. Checklist tutup buku M4 + baris "Kas Sopir = trip belum SETTLED".

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Biaya hanya catatan (Q6 A) | Ringan | Uang sopir tidak bisa direkonsiliasi | Pemilik memilih C |
| Selisih ke Beban Selisih Kas (seperti salesman) | Konsisten M5 | Kekurangan uang sopir tanggungan sopir, bukan beban perusahaan | Piutang Karyawan lebih tepat |
| Pakai ulang dokumen setoran salesman | Tanpa tabel baru | Tidak punya uang jalan & biaya | Settlement trip khusus, jurnal lewat facade yang sama |

## Consequences
- (+) Semua uang yang dipegang sopir terlihat per trip dan per orang; neraca tetap tertutup.
- (−) Kolektor RCV kini dua jenis — validasi CHECK di DB.
- Akun baru (bila belum ada): 1-1170 Kas Sopir (induk), 1-1180 Piutang Karyawan, 6-2110 BBM Pengiriman, 6-2120 Tol & Parkir, 6-2190 Beban Pengiriman Lain, Pendapatan Lain-lain.
