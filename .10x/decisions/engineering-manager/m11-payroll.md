# Engineering Manager — M11 HRD-2 Penggajian (rencana v0.12.0)

Branch `feat/m11-payroll` → **v0.12.0 Inti penggajian**. Dasar: spec `2026-11-22-hrd2-payroll-design.md` (Q1 B · Q2 C · Q3 C · Q4 C · Q5 C · Q6 C · Q7 B), **ADR-041** (modul `payroll`, `@vantor/payroll-core`, tabel tarif bertanggal, facade), ADR-040 (data sensitif), mesin approval M1a. Acuan tampilan: mockup 2026-11-22 (siklus penggajian, slip HP, struktur gaji) dan design system HRD v0.11.1.

Urutan: **mesin hitung dulu** (paling berisiko: pajak & BPJS), lalu backend, lalu tampilan. Berbeda dari M10 (frontend dulu) karena angka gaji harus benar sebelum ada layar yang menampilkannya.

Tiap tugas selesai jika:
- unit/integration test, lint, typecheck, dan **boundaries** hijau (CI ikut memeriksa batas modul);
- ada E2E untuk alur yang menyentuh layar;
- tampilan diperiksa di lebar desktop dan HP, axe bersih;
- hasilnya di-commit.

Pemilik dimintai pendapat setelah **C1** (angka acuan hitungan) dan **C5** (tampilan).

## C1. Kontrak & mesin hitung `@vantor/payroll-core`
- Paket baru `packages/payroll-core` (tanpa Nest/Prisma), skema zod di `contracts/payroll.ts`: golongan, komponen, profil, tabel tarif, baris slip, siklus.
- Fungsi murni: `prorate`, `overtimePay` (PP 35/2021, hari kerja & libur), `bpjs` (Kesehatan, JHT, JKK per risiko, JKM, JP, batas upah), `pph21Ter` (A/B/C bulanan, harian), `grossUp` (iterasi sampai seimbang), `pph21Annual` (Desember/bulan keluar — dasar, diuji tuntas di v0.12.3), `netFloor` (PY-R05), `payslip` (gabungan → rincian per komponen).
- Tabel tarif awal (BPJS, TER, PTKP, batas upah) sebagai data bertanggal, diverifikasi dari peraturan.
- **≥ 60 kasus unit** dengan angka acuan manual (tetap, kontrak, harian, karyawan baru tengah bulan, lembur libur, gross vs gross-up).
- **→ tunjukkan angka acuan ke pemilik**

## C2. Skema `payroll` & pengaturan
- Modul perusahaan `payroll` (butuh `hrd`), izin `payroll.*`, peran bawaan: Manajer HRD siapkan, Manajer Keuangan setujui & bayar.
- Migrasi skema `payroll`: `grades`, `components`, `grade_components`, `profiles` (bertanggal, nominal terenkripsi), `tax_tables`.
- API pengaturan: struktur gaji per golongan, profil gaji per karyawan (riwayat bertanggal), tabel tarif (teraudit).
- Facade `HrPayrollFacade` di `hr/public`: ringkasan kehadiran per karyawan per periode, status kunci periode, daftar karyawan aktif dengan jenis kepegawaian & PTKP.
- Seed demo: 4 golongan, profil untuk ±50 karyawan demo.

## C3. Siklus penggajian (bulanan & mingguan)
- `runs`, `run_lines`, `adjustments`; mesin status `DRAF → MENUNGGU_PERSETUJUAN → DISETUJUI → DIBAYAR_SEBAGIAN → DIBAYAR → DITUTUP` (+ ditolak → draf).
- Hitung draf dari periode terkunci (bulanan) atau absen minggu itu (mingguan, buruh harian); hitung ulang selama draf; versi tabel tarif disimpan per siklus.
- Cek selisih: naik/turun > ambang, rekening kosong, bersih di bawah batas, karyawan baru/keluar.
- Penyesuaian satu kali (bonus manual, potongan lain, koreksi periode lalu) beralasan.

## C4. Persetujuan, pembayaran & jurnal
- Approval M1a: jenis dokumen `PAYROLL_RUN`, tahap & ambang per perusahaan, pemisahan tugas; pengajuan HR masuk kotak Approval umum (**TD-60**).
- Pembayaran: file bank (BCA, Mandiri, BRI, BNI, CSV umum) dibuat saat diunduh; tunai dari kas; status per orang; kirim ulang gagal; pembayaran dipecah.
- Jurnal lewat facade Accounting (beban per cabang/departemen ↔ utang gaji/BPJS/PPh 21) dan bukti kas per pembayaran; periode tertutup ditolak.
- Outbox `payroll.RunApproved`, `payroll.RunPaid`.

## C5. Tampilan HRD › Penggajian
- Halaman siklus (mockup): langkah, kartu ringkasan, tabel gaji dengan tanda cek, panel rincian per karyawan, penyesuaian, kirim untuk disetujui.
- Pembayaran: pilih rekening sumber, unduh file per bank, tandai dibayar per orang/kelompok, kirim ulang.
- Pengaturan HRD › **Penggajian**: struktur gaji per golongan, tabel tarif; tab **Gaji** di panel karyawan (profil, riwayat).
- Nominal tersamar untuk selain Manajer HRD/Keuangan; pembukaan tercatat.
- **→ tunjukkan ke pemilik**

## C6. Slip HP, integrasi & rilis
- Absensi › **Slip gaji** (PIN, unduh PDF), notifikasi saat slip terkirim.
- Asisten AI: `biaya_gaji_periode`, `slip_saya` (tanpa nama di `data`).
- Kantor 3D: reaksi staf HRD/Keuangan saat gaji dibayar (tanpa nominal).
- Regresi penuh, review QA & keamanan, CHANGELOG, **v0.12.0**.

## Sesudah v0.12.0
- **v0.12.2** — kasbon & pinjaman (P9), THR (P10), siklus bonus berbasis aturan (P11).
- **v0.12.3** — laporan (P13), hitung tahunan Desember/keluar tuntas, 1721-A1.
