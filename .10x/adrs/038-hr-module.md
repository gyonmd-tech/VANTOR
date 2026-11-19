# ADR-038: Modul HRD — karyawan terpisah dari akun, kehadiran dari event mentah, saldo cuti sebagai buku besar

**Status:** Accepted
**Date:** 2026-11-17
**Feature:** m10-hrd
**Author:** 10x-Team (Architect + Staff Engineer)

## Context
HRD-1 menambah data karyawan, organisasi, jadwal, kehadiran (HP + mesin absensi), cuti, dan pengajuan lembur, untuk banyak jenis usaha. Tidak semua karyawan punya akun login; data pribadi sensitif (UU PDP); kehadiran datang dari beberapa sumber yang bisa terlambat, ganda, atau dikoreksi; saldo cuti harus bisa dipertanggungjawabkan; HRD-2 (penggajian) akan membaca semua ini.

## Decision
1. **Modul API `hr`** (schema Postgres `hr`), mengikuti pola modul lain (application services, facade publik, izin `hr.*`, event outbox). Ruang kerja **HRD** dan **Karyawan** (`landing: false`).
2. **Karyawan ≠ pengguna.** `hr.employees` berdiri sendiri; `user_id` opsional & unik menautkan ke akun. "Buatkan akun" membuat pengguna dengan peran Karyawan. Modul lain tetap memakai pengguna; HR memakai karyawan.
3. **Kolom tambahan** sebagai definisi (`hr.employee_fields`: tipe, wajib, sensitif) + nilai di kolom JSONB `custom` pada karyawan (divalidasi terhadap definisi oleh zod yang dibangun dari definisi). Kolom standar tetap kolom biasa (dipakai payroll HRD-2).
4. **Kehadiran = event mentah + hari olahan.** `hr.attendance_events` hanya-tambah (HP, mesin, impor, koreksi; waktu server, lokasi, foto, sumber, kunci dedup). `hr.attendance_days` dihitung ulang (fungsi murni di contracts) setiap event/jadwal/cuti/libur yang menyentuh hari itu berubah. Koreksi = event bertanda koreksi yang disetujui, bukan menimpa.
5. **Saldo cuti = buku besar** `hr.leave_ledger` (grant, use, expire, adjust beralasan); saldo = jumlah baris. Pemakaian dibuat saat cuti disetujui dan dibalik saat dibatalkan.
6. **Atasan = peran Atasan + `hr.supervisor_scopes`** (karyawan/departemen/cabang). Cakupan diterapkan di layanan HR (seperti filter cabang yang ada), bukan di UI.
7. **Data sensitif** disamarkan di DTO kecuali untuk Manajer HRD/pemilik; pembukaan utuh lewat endpoint terpisah yang mencatat `hr.sensitive_access_log`.
8. **Mesin absensi**: `hr.devices` (token hash, cabang, aktif) + `POST /hr/devices/punches` (token Bearer, hanya-tulis); impor file lewat Data Hub dengan profil pemetaan kolom per merek.
9. **Foto selfie** disimpan terkompresi (bytea, seperti foto profil) dengan retensi (bawaan 90 hari) oleh worker.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Perluas `core.users`/`user_profiles` jadi karyawan | Tanpa tabel baru | Karyawan tanpa akun tak bisa ada; data sensitif bercampur dengan auth | Q4: tidak semua karyawan punya akun |
| Simpan hanya status harian (tanpa event mentah) | Lebih kecil | Koreksi menimpa sejarah; mesin terlambat tak bisa dihitung ulang | Kehadiran harus bisa ditelusuri & dihitung ulang |
| Saldo cuti sebagai satu angka | Sederhana | Tak bisa dijelaskan/diaudit; carry-over & pembatalan rawan | HR-R06 |
| Kolom tambahan sebagai tabel EAV | Kueri per kolom mudah | Join berat; validasi tersebar | JSONB + definisi cukup untuk HRD-1 |

## Consequences
### Positive
- HRD-2 (payroll) membaca kehadiran harian, lembur disetujui, dan saldo yang dapat dipertanggungjawabkan.
- Sumber kehadiran baru (mis. integrasi merek tertentu) cukup menulis event.
### Negative
- Hitung ulang hari saat data masuk menambah kerja tulis (dibatasi per karyawan × tanggal).
- Dua konsep orang (pengguna & karyawan) harus dijelaskan di UI ("Buatkan akun").
### Risks
- Shift lintas tengah malam & zona waktu: semua tanggal kerja dihitung WIB per cabang (Asia/Jakarta), diuji unit.
- Lokasi palsu dari HP: radius hanya penghalang wajar; foto + catatan sebagai bukti, bukan jaminan.

## Dependencies
- ADR-037 (saklar modul), ADR-032 (ruang kerja), ADR-035 (alat Asisten AI), ADR-010 (mesin approval), ADR-011 (Data Hub).

## Amandemen (2026-11-19, saat B4–B6 dibangun)
Yang dibangun berbeda dari keputusan di atas pada empat titik. Alasannya dicatat di sini supaya HRD-2 tidak salah membaca.

1. **Hari olahan dihitung saat dibaca, bukan disimpan** (§4). Tidak ada `hr.attendance_days`. Status harian dihitung dari jadwal terbit × event × cuti disetujui × libur, memakai `computeAttendanceDay` yang sama dengan web. Tidak ada data turunan yang bisa basi, dan koreksi atau mesin yang terlambat langsung terlihat. Rekap sebulan untuk ±50 orang tetap cepat. Hasil yang dibekukan untuk penggajian adalah **snapshot saat periode ditutup** (`hr.periods.snapshot`). Kalau jumlah karyawan besar membuat rekap lambat, tabel hari bisa ditambahkan nanti sebagai cache tanpa mengubah API.
2. **Mesin**: penerima memakai `POST /hr/machine/push` dengan header `x-device-token` (§8), mengikuti pola token perangkat POS dan tetap mengikuti saklar modul. Impor file memakai `POST /hr/machine-import` (CSV atau ZKTeco attlog), belum lewat Data Hub. Data mentah disimpan di `hr.machine_punches` (dedup mesin+ID+waktu). ID yang belum dipetakan menunggu dulu dan menjadi event saat dipetakan.
3. **Persetujuan memakai `hr.requests` sendiri, bukan mesin Approval inti** (ADR-010). Mesin inti menentukan penyetuju menurut **peran**, sedangkan HR butuh **orang tertentu**: atasan karyawan itu sendiri, atau rekan dalam tukar shift. Rantai langkah (REKAN → ATASAN → HR menurut `approvalSteps`) disimpan di satu catatan pengajuan, sesuai ADR-039. Pengajuan HR belum muncul di kotak Approval umum (`/approvals`).
4. **Atasan = `employees.supervisor_id`** (§6). `hr.supervisor_scopes` (cakupan departemen atau cabang) belum dibuat. Tim saya dan langkah ATASAN memakai atasan langsung.

Buku besar cuti (§5) dibangun sesuai keputusan, dengan dua aturan tambahan:
- Baris tahunan GRANT/CARRY/EXPIRE dibuat sekali per tahun saat saldo pertama kali dibaca (kunci `ref`).
- Sisa tahun lalu sudah ikut terhitung di jumlah baris. Karena itu CARRY hanya penanda 0 hari, dan yang dicatat hanya yang hangus.
