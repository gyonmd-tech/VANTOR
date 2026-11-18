# ADR-039 — Dua modul (HRD & Absensi) dan frontend dulu dengan lapisan data contoh

**Tanggal:** 2026-11-17 · **Status:** Accepted · **Mengubah:** ADR-037 (daftar modul), ADR-038 (urutan pengerjaan; model data tetap)

## Konteks
Sesudah 26 contoh visual HRD-1 di kanvas disetujui arahnya, pemilik meminta:
1. HRD-1 dipecah menjadi **dua modul**: **Absensi** sebagai tempat karyawan absen dan mengajukan, dan **HRD** sebagai tempat HR mengelola, termasuk menerima atau menolak cuti dan lembur.
2. Pengerjaan dimulai dari **frontend untuk semua halaman**, sedangkan backend menyusul.

## Keputusan
### 1. Batas modul
| | **Absensi** (`absensi`) — sisi karyawan & atasan, utama HP | **HRD** (`hrd`) — sisi HR, utama desktop |
|---|---|---|
| Halaman | Absen (+ di luar lokasi, wajah gagal, tanpa sinyal), Jadwal saya, Riwayat absen & koreksi, **Ajukan** (cuti/izin, lembur, tukar shift, koreksi absen), Data saya, notifikasi, **Tim saya** untuk atasan (persetujuan tahap 1) | Dasbor HRD, Karyawan (+ karyawan baru), Organisasi, Jadwal shift (perencana), Kehadiran (papan hari ini), Rekap & tutup periode, **Cuti & lembur** (persetujuan tahap HR, kalender, buku saldo), Pengaturan HRD (jenis cuti, aturan absen, kalender libur, shift, lembur, alur persetujuan, kolom tambahan, mesin absensi, akses data sensitif), Log akses, Mulai HRD (perusahaan baru) |
| Ruang kerja | **Karyawan** (HP), menu **Tim saya** untuk pemegang peran Atasan | **HRD** |
| Ketergantungan | **butuh `hrd`** (data karyawan, jadwal, dan aturan ada di HRD) | — |

- Alur pengajuan: karyawan mengajukan di Absensi → atasan menjawab di Tim saya (tahap 1) → HR menjawab di HRD › Cuti & lembur kalau alur persetujuan meminta tahap HR (misalnya cuti lebih dari 3 hari). Keduanya memakai satu catatan pengajuan yang sama (Approval).
- Daftar `MODULES` (ADR-037) mendapat dua entri `hrd` dan `absensi`. Izin dibagi per modul: `hr.*` untuk HRD, `attendance.self.*` dan `attendance.team.*` untuk Absensi.
- Model data ADR-038 tetap sama: satu schema `hr`. Pemisahan modul hanya di tingkat izin, menu, dan ruang kerja.

### 2. Frontend dulu
- Semua halaman dibangun di `apps/web`, di bawah `features/hrd` dan `features/absensi`, memakai **data contoh** yang dilayani oleh satu **lapisan data** per modul:
  - `HrdData` dan `AbsensiData` adalah antarmuka async yang bentuknya mengikuti skema zod di `packages/contracts` (`hr.ts`, `attendance.ts`);
  - implementasi pertamanya `mock` (fixture deterministik + state di memori yang bisa berubah, sehingga alur ajukan → setujui berjalan);
  - halaman memanggil lapisan ini lewat `@tanstack/react-query`, sama seperti modul lain.
- Saat backend siap, implementasi `api` menggantikan `mock` di balik antarmuka yang sama, tanpa mengubah halaman. Pilihan sumber data diatur lewat satu flag lingkungan (`NEXT_PUBLIC_HR_DATA=mock|api`). Bawaannya `mock` sampai backend modul itu selesai.
- Saklar modul di frontend (menu, ruang kerja, `/start`) dibaca dari daftar modul aktif di sesi. Selama fase frontend, nilainya disediakan oleh lapisan data contoh untuk dua modul baru.
- Data contoh tidak pernah dikirim ke server dan tidak bercampur dengan data perusahaan.

## Konsekuensi
- **+** Pemilik bisa mencoba seluruh alur HRD-1 jauh lebih awal, dan tampilan bisa direvisi sebelum backend terkunci.
- **+** Skema di `contracts` jadi kontrak tunggal antara frontend dan backend nanti.
- **−** Ada risiko perbedaan antara perilaku data contoh dan backend asli (misalnya hitungan kehadiran atau saldo). Mitigasinya: logika murni (`computeAttendanceDay`, saldo cuti dari buku besar) ditulis sekali di `packages/contracts` atau `domain-kit` dan dipakai oleh mock maupun API.
- **−** Fase frontend tidak bisa dirilis ke produksi sebagai fitur aktif. Kedua modul tetap tersembunyi di balik saklar modul sampai backend tersambung.
