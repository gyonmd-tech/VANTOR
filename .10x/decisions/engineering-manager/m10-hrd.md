# Engineering Manager — M10 HRD-1 (2026-11-17)

Branch `feat/m10-hrd` dari `main` (v0.10.2) → v0.11.0. Perkiraan ± 4–5 minggu. Sebelum kode: contoh visual layar utama di kanvas design system untuk disetujui pemilik. Tiap tugas: unit + integration + E2E terkait hijau, commit.

1. **Saklar modul (platform)**: `MODULES` + izin efektif + `core.company_modules` + Administrasi › Modul; uji bahwa mematikan modul lama (mis. Distribusi) menyembunyikan ruang kerja, menu, alat AI, peran Kantor 3D, dan API.
2. **Contracts & data HR**: skema, migrasi schema `hr`, izin & peran (Manajer HRD, Staf HRD, Atasan, Karyawan), ruang kerja HRD & Karyawan, `computeAttendanceDay`, `leaveBalance`, penyamaran.
3. **Karyawan & organisasi**: CRUD karyawan + kolom tambahan + dokumen + buatkan akun + mutasi; departemen, jabatan, bagan, atasan & cakupan; log akses sensitif; impor Data Hub; web HRD › Karyawan & Organisasi.
4. **Jadwal & shift**: pola kerja, shift, kalender jadwal tim, libur, tukar shift; web.
5. **Kehadiran**: event + hitung ulang hari, absen HP (lokasi + foto + antrean offline), mesin (token, API penerima, impor file + profil pemetaan, pemetaan ID), koreksi, papan hari ini & rekap; retensi foto.
6. **Cuti**: jenis cuti, buku besar, pengajuan + approval, kalender cuti, status profil otomatis.
7. **Lembur & sisa pengajuan**: pengajuan lembur, koreksi absen, tukar shift, perubahan data diri — semua lewat Approval.
8. **Layanan mandiri & Tim saya**: ruang kerja Karyawan (HP), menu Tim saya untuk Atasan.
9. **Integrasi & demo**: alat Asisten AI HR, peran HRD di Kantor 3D + karyawan cuti tidak tampil, data demo (tautan pengguna ↔ karyawan, organisasi, jadwal, ± 2 bulan kehadiran via simulator, mesin tiruan).
10. **Uji & rilis**: regresi penuh, review QA/keamanan (UU PDP), CHANGELOG `[0.11.0]`, README; tanya pemilik sebelum merge/tag/push.

Risiko: perhitungan kehadiran (shift malam, zona waktu, cuti setengah hari) — uji unit sejak tugas 2; saklar modul menyentuh resolve sesi semua permintaan — tugas 1 diregresi penuh; ukuran rilis — titik aman sesudah tugas 6 (karyawan + jadwal + kehadiran + cuti sudah bernilai).
