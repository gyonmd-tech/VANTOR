# ADR-041: Modul Penggajian — skema `payroll`, mesin hitung murni `payroll-core`, tabel tarif bertanggal, posting & approval lewat facade

**Status:** Accepted
**Date:** 2026-11-22
**Feature:** m11-payroll (HRD-2)
**Author:** 10x-Team (Architect + Staff Engineer + Security Engineer)

## Context
HRD-2 menghitung gaji bulanan dan mingguan dari kehadiran M10 yang terkunci, dengan PPh 21 (TER, gross atau gross-up), BPJS, lembur PP 35/2021, THR, bonus berbasis aturan, serta kasbon dan pinjaman (spec `2026-11-22-hrd2-payroll-design.md`, Q1–Q7). Hitungan ini harus bisa diuji tanpa database, mengikuti peraturan yang tarifnya berubah dari waktu ke waktu, membuat jurnal ke Accounting, dan disetujui lewat mesin approval M1a. Nominal gaji adalah data sensitif (ADR-040), dan batas modul (dependency-cruiser) harus tetap bersih — v0.11.0 sempat lolos dengan pelanggaran batas modul.

## Decision
1. **Modul baru `payroll`** (skema PostgreSQL `payroll`, modul perusahaan `payroll` yang butuh `hrd`), terpisah dari `hr`. Menu tampil di ruang kerja HRD. Modul lain memakainya hanya lewat `payroll/public/`.
2. **Mesin hitung murni di paket `@vantor/payroll-core`** (seperti `pos-core`): fungsi tanpa Nest/Prisma — `prorate`, `overtimePay`, `bpjs`, `pph21Ter`, `pph21Annual`, `grossUp`, `thr`, `installmentCap`. Masukan: profil, kehadiran ringkas, tabel tarif; keluaran: baris slip dengan rincian per komponen. Diuji unit dengan angka acuan manual.
3. **Tabel tarif bertanggal berlaku** (`payroll.tax_tables`: jenis BPJS/TER/PTKP/batas upah, `effective_from`, isi JSON tervalidasi zod). Siklus memakai tabel yang berlaku di akhir periode dan menyimpan versi yang dipakai di siklus itu, sehingga hitungan lama tetap bisa dijelaskan setelah tarif berubah. Pembaruan tarif lewat Pengaturan (teraudit), tanpa rilis kode.
4. **Data yang dibutuhkan dari modul lain hanya lewat facade publik:** kehadiran ringkas per karyawan per periode dan status kunci periode lewat `hr/public` (facade baru `HrPayrollFacade`); jurnal lewat facade Accounting (posting dengan cabang & departemen, menghormati periode tertutup); bukti kas lewat facade Accounting; persetujuan lewat mesin approval core (jenis dokumen `PAYROLL_RUN`, `PAYROLL_LOAN`).
5. **Siklus sebagai mesin status** `DRAF → MENUNGGU_PERSETUJUAN → DISETUJUI → DIBAYAR_SEBAGIAN → DIBAYAR → DITUTUP` (+ `DITOLAK → DRAF`). Angka dibekukan saat disetujui; koreksi hanya lewat penyesuaian di siklus berikutnya. Pembayaran tercatat per orang (`payment_items`: dibayar/tertunda/gagal), sehingga pembayaran dipecah dan kirim ulang tidak mengubah angka siklus.
6. **Sensitivitas:** nominal di `profiles` dan `run_lines` disimpan terenkripsi (secret-box ADR-040, kunci `HR_DATA_KEY`); total agregat per siklus/departemen tidak terenkripsi agar laporan dan Asisten AI bisa membaca tanpa nominal per orang. Pembukaan nominal per orang tercatat di log akses HR (jenis `GAJI`).
7. **File bank dibuat saat diunduh** (generator per format bank di `payroll/infrastructure/bank-files`), tidak disimpan; yang disimpan hanya hash dan ringkasannya.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Hitungan di dalam modul `hr` | Satu modul | Modul `hr` sudah besar; payroll bisa dijual/dimatikan terpisah | Prinsip modul per perusahaan |
| Tarif ditanam di kode | Sederhana | Setiap perubahan peraturan butuh rilis; siklus lama tidak bisa dijelaskan | PY-R04 |
| Hitungan di SQL/dbt | Cepat untuk banyak orang | Sulit diuji per kasus, logika pajak tersebar | Mesin murni lebih mudah diaudit |
| Integrasi langsung API bank | Tanpa unggah manual | Kontrak per bank, keamanan kredensial | Di luar scope (file massal cukup) |

## Consequences
### Positive
- Hitungan pajak & BPJS teruji tanpa database; tarif bisa diperbarui tanpa rilis.
- Modul tetap rapi di batas (`hr/public`, facade Accounting, approval core) — boundaries diperiksa di CI.
- Jurnal gaji otomatis per cabang & departemen.
### Negative
- Paket baru dan skema baru (migrasi, seed tarif).
- Enkripsi nominal per baris menambah biaya baca untuk laporan per orang (laporan agregat memakai total yang tidak terenkripsi).
### Risks
- Kesalahan tarif atau aturan pajak → mitigasi: angka acuan manual di unit test, tabel tarif diverifikasi sebelum rilis, siklus bisa dihitung ulang selama draf.
