# Engineering Manager — M10 HRD-1 (rencana ulang 2026-11-17: frontend dulu, dua modul)

Branch `feat/m10-hrd` → v0.11.0. Dasar: ADR-037, ADR-038, **ADR-039** (modul **HRD** + modul **Absensi**; frontend dulu dengan lapisan data contoh). Acuan tampilan: 26 artboard di kanvas "Vantor M10 — HRD-1" dan pedoman bahasa di dalamnya.

Tiap tugas selesai jika:
- unit test, lint, dan typecheck hijau;
- ada E2E untuk alur tugas itu dengan data contoh;
- tampilan diperiksa di lebar desktop dan HP;
- hasilnya di-commit.

Pemilik dimintai pendapat setelah tugas F3, F6, dan F9.

## Fase A — Frontend (data contoh)
**F1. Fondasi**
- Skema zod `contracts/hr.ts` dan `contracts/attendance.ts`: karyawan, organisasi, shift & jadwal, event & hari kehadiran, jenis cuti & buku besar, pengajuan, mesin, kolom tambahan, log akses.
- Logika murni dengan uji unit: `computeAttendanceDay` (termasuk shift lintas tengah malam), saldo cuti dari buku besar (prorata, sisa dibawa, hangus), radius lokasi, penyamaran.
- Lapisan data `HrdData`/`AbsensiData` + implementasi `mock` dengan fixture deterministik (128 karyawan, 4 cabang, ± 2 bulan kehadiran) dan state di memori.
- Hook react-query.
- Entri `hrd` dan `absensi` di `MODULES`, ruang kerja **HRD** dan **Karyawan**, menu di sidebar dan `/start`, warna ruang kerja.
- Komponen bersama dari mockup: kartu angka berwarna, tabel padat dengan tampilan tersimpan, filter, pilih kolom, aksi massal, panel kanan, bar/donat/sparkline ringan, pil status, saklar, langkah (stepper).

**F2. HRD › Karyawan**
- Tabel dengan panel data karyawan di kanan.
- Karyawan baru: wizard 7 langkah dengan draf otomatis dan status kepegawaian dinamis.
- Kolom tambahan tampil di formulir.
- Penyamaran data sensitif per peran (tiruan).

**F3. HRD › Organisasi, Jadwal shift, dan Dasbor**
- Bagan organisasi dengan panel unit.
- Perencana jadwal mingguan: kebutuhan staf, shift terbuka, konflik aturan, staf per jam, templat shift.
- Dasbor HRD.
- **→ tunjukkan ke pemilik**

**F4. HRD › Kehadiran dan Rekap**
- Papan hari ini: status, arus kedatangan, linimasa shift per orang, umpan absen langsung, kesehatan mesin.
- Rekap bulanan dengan alur tutup periode dan daftar masalah yang harus selesai dulu.

**F5. HRD › Cuti & lembur**
- Kotak persetujuan tahap HR: menerima atau menolak, dengan alasan.
- Kalender cuti tim.
- Buku saldo per karyawan dan penyesuaian saldo.
- Tab lembur.

**F6. HRD › Pengaturan**
- 9 bagian: jenis cuti, aturan absen, kalender libur, shift & pola kerja, lembur, alur persetujuan, kolom tambahan, mesin absensi (perangkat, impor file, pemetaan ID), akses data sensitif.
- Log akses.
- Mulai HRD untuk perusahaan baru, termasuk tombol "Isi data contoh".
- **→ tunjukkan ke pemilik**

**F7. Absensi (HP) — absen dan jadwal**
- Absen masuk/pulang (lokasi dan kamera tiruan).
- Tiga keadaan khusus: di luar lokasi, wajah belum terbaca, tanpa sinyal dengan antrean.
- Jadwal saya.
- Riwayat absen dengan koreksi.

**F8. Absensi (HP) — Ajukan, Data saya, Tim saya**
- Ajukan: cuti/izin dengan kalender, lembur, tukar shift, koreksi.
- Data saya, termasuk perubahan data yang menunggu dicek HR.
- Notifikasi dalam aplikasi sesuai pedoman bahasa.
- **Tim saya** untuk atasan (persetujuan tahap 1).
- Alur penuh dengan data contoh: karyawan ajukan → atasan setujui → HR setujui → saldo dan kalender berubah.

**F9. Administrasi › Modul, uji, dan review frontend**
- Halaman Modul dengan panel dampak dan ketergantungan (`absensi` butuh `hrd`). Selama fase ini, efeknya pada menu dan ruang kerja disimulasikan.
- Regresi E2E semua modul lama.
- Cek aksesibilitas dan tampilan HP.
- Review bahasa.
- **→ demo ke pemilik**
- Kedua modul tetap tersembunyi untuk perusahaan nyata sampai Fase B selesai.

## Fase B — Backend (menyusul, satu per satu menyambung ke lapisan data)
- **B1.** Saklar modul platform (ADR-037): `core.company_modules`, izin efektif, API, alat AI, Kantor 3D; regresi penuh.
- **B2.** Schema `hr` dan migrasi, peran & izin (Manajer HRD, Staf HRD, Atasan, Karyawan), penyamaran dan log akses di server.
- **B3.** API karyawan & organisasi + kolom tambahan + Buatkan akun + impor Data Hub → `api` untuk F2–F3.
- **B4.** API jadwal & shift, kalender libur, tukar shift.
- **B5.** API kehadiran:
  - event dan hitung ulang hari;
  - absen HP (radius diperiksa server, foto dengan retensi 90 hari, antrean offline);
  - mesin (token, API penerima, impor file, pemetaan ID);
  - koreksi;
  - rekap dan tutup periode.
- **B6.** API cuti & lembur: buku besar, Approval dua tahap, status profil Cuti.
- **B7.** Integrasi: alat Asisten AI HR, peran HRD di Kantor 3D, data demo di server.
- **B8.** Uji & rilis v0.11.0:
  - regresi penuh;
  - review QA dan keamanan (UU PDP);
  - CHANGELOG dan README;
  - tanya pemilik sebelum merge, tag, atau push.

## Risiko
- **Mock berbeda dari backend.** Logika murni ditulis sekali di `contracts`/`domain-kit` dan dipakai bersama. Bentuk data dikunci oleh skema zod, dan uji kontrak memeriksa `mock` dan `api` dengan kasus yang sama.
- **Fase A panjang tanpa backend.** Titik aman ada sesudah F6 (sisi HR lengkap) dan F8 (sisi karyawan lengkap); keduanya bisa didemokan.
- **Komponen layar padat.** Desktop 1440 px dengan panel kanan harus tetap terbaca di 1280 px. Uji lebar 1280 dan 390 dimasukkan sejak F1.
