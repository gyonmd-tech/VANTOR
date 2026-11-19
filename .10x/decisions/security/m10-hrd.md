# Security — M10 HRD & Absensi (2026-11-19)

Data karyawan adalah data pribadi (UU PDP 27/2022). Sebagian, seperti NIK, rekening, alamat, dan foto wajah, termasuk data yang perlu perlindungan lebih.

## Data sensitif (ADR-040)
- NIK, NPWP, rekening, dan alamat disimpan di tabel terpisah `hr.employee_sensitive`, terenkripsi secret-box dengan `HR_DATA_KEY`.
  - Produksi tanpa kunci → `HR_KEY_MISSING`; tidak ada kunci bawaan di produksi.
  - Pencarian NIK memakai HMAC (`nik_hash`), tanpa membuka nilainya.
- Setiap respons menyamarkan data sensitif. Nilai utuh hanya lewat `POST /hr/employees/:id/reveal`:
  - aturan per peran sama dengan web (Manajer HRD langsung; Staf HRD dan Admin dengan alasan; Atasan dan Karyawan tidak);
  - setiap pembukaan tercatat di `hr.sensitive_access_log` dan ditandai bila di luar jam kerja atau lebih dari 20 kali sehari.
- **Ubah data diri:** alamat dan rekening baru disimpan **terenkripsi** di pengajuan (`sealed`).
  - HR melihatnya tersamar sampai disetujui.
  - Nilai mentah tidak pernah ada di respons, audit, outbox, atau log (diuji: baris DB tidak memuat teks alamat baru).
- **Data saya:** karyawan melihat alamatnya sendiri utuh. Itu data miliknya sendiri, bukan pembukaan data orang lain, jadi tidak dicatat di log akses.
- **Rekan** (`/absensi/colleagues`, untuk memilih teman tukar shift): hanya nama, jabatan, dan cabang. Kontak, tanggal lahir, tanggal masuk, data sensitif, dan kolom tambahan dikosongkan (minimisasi, review B8).

## Akses
- Semua rute `/hr/*` memakai izin `hr.*`; rute `/absensi/*` memakai `attendance.*`. Keduanya ikut saklar modul (ADR-037) lewat izin efektif.
- Penerima mesin `POST /hr/machine/push` adalah rute publik, jadi saklar modul dicek di dalamnya (diuji: modul HRD mati → 403).
- **Absensi selalu atas diri sendiri:** karyawan ditemukan dari akun yang masuk (`user_id`). Akun tanpa data karyawan → 403.
- **Persetujuan bergantung orangnya, bukan perannya:**
  - REKAN hanya bisa diputuskan oleh akun si rekan;
  - ATASAN oleh akun atasan langsung;
  - HR oleh pemegang `hr.request.decide`. Langkah ATASAN tanpa atasan jatuh ke HR.
  - Tidak ada yang bisa memutuskan pengajuannya sendiri (diuji).
- Pengajuan dikunci per karyawan (advisory lock) supaya dua kiriman bersamaan tidak lolos cek tumpang tindih, saldo, atau satu-per-tanggal (review B8).
- Periode yang sudah ditutup mengunci absen, koreksi, dan cuti di bulan itu (409).

## Absen HP & foto
- Jarak ke cabang dihitung server dari koordinat HP. Di luar radius → wajib alasan, atau ditolak bila aturan tidak mengizinkan.
  - **Batas:** lokasi palsu dari HP tidak bisa dicegah sepenuhnya; radius hanya penghalang wajar (risiko ADR-038).
  - Cabang tanpa koordinat → jarak tidak dicek. HR perlu mengisi lokasi cabang.
- Skor wajah datang dari HP dan dicatat apa adanya. Percobaan ketiga diterima dengan skor rendah untuk ditinjau HR. Ini **bukan** verifikasi biometrik di server.
- Foto selfie (JPEG, ≤ ±300 KB):
  - disimpan di `hr.attendance_photos` dan dihapus otomatis setelah `photoRetentionDays` (bawaan 90 hari; job per jam; diuji);
  - **tidak ada endpoint untuk membaca foto** di HRD-1 (minimisasi);
  - web belum mengirim foto (kamera masih simulasi).
- Absen tersimpan tanpa sinyal: waktu dari HP diterima paling lama `offlineMaxHours` ke belakang dan tidak boleh di masa depan (+2 menit).

## Mesin absensi
- Token dibuat acak 24 byte, hanya hash sha256 yang disimpan. Token tampil sekali, bisa diganti, dan token lama langsung mati (diuji).
- Kiriman ganda diabaikan (kunci mesin+ID+waktu). ID yang belum dipetakan disimpan sebagai data mentah, dan jadi absen setelah HR memetakannya.
- Impor file dibatasi ±1,9 MB agar muat batas permintaan API 2 MB (review B8).

## Ke luar sistem
- **Asisten AI (AI-R03):** 5 alat HR mengirim ke penyedia hanya angka, tanggal, dan angka milik penanya sendiri. Nama karyawan hanya di tabel layar (diuji: data ke model tidak memuat nama karyawan mana pun).
- **Kantor 3D (OF-R03):** event HR hanya membawa jumlah (tap, hari cuti, perubahan jadwal, % cuti) dan bulan periode. Payload outbox HR kosong (diuji: tanpa nama).
- **Audit:** perubahan dicatat tanpa nilai sensitif (perubahan data hanya mencatat nama kolomnya; penyesuaian saldo mencatat alasannya).

## Belum (HRD berikutnya)
- Hak subjek data (ekspor dan hapus data karyawan yang sudah keluar, masa simpan data kehadiran).
- Lampiran surat dokter (unggahan perlu pemindaian dan retensi).
- Cakupan atasan per departemen atau cabang (`supervisor_scopes`).
- Verifikasi wajah di server.
