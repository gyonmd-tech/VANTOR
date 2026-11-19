# SDE — M10 HRD & Absensi: utang teknis (2026-11-19)

- **TD-60** Pengajuan HR belum tampil di kotak Approval umum (`/approvals`). Persetujuan hanya ada di Tim saya dan HRD › Cuti & lembur (ADR-038 amandemen §3).
- **TD-61** `hr.supervisor_scopes` belum ada. Atasan = atasan langsung (`supervisor_id`), jadi kepala cabang yang bukan atasan langsung tidak melihat timnya.
- **TD-62** Status harian dihitung saat dibaca. Untuk ratusan karyawan, rekap bulanan perlu cache (`hr.attendance_days`) tanpa mengubah API (ADR-038 amandemen §1).
- **TD-63** Impor file mesin belum lewat Data Hub (profil pemetaan kolom per merek). Saat ini hanya CSV generik dan ZKTeco attlog.
- **TD-64** Jumlah cuti per bulan kantor (`lastPct`) disimpan di memori per instance API. Dengan banyak instance, event "porsi cuti" bisa terkirim ganda (aman, hanya berulang).
- **TD-65** Web belum mengirim foto selfie (kamera simulasi) dan belum ada tampilan foto untuk HR. Server sudah menerima dan menghapus sesuai retensi.
- **TD-66** Lampiran surat dokter belum bisa diunggah (`leave.attachment` selalu null).
- **TD-67** Halaman Pengaturan › Jenis cuti mengandalkan minimal satu jenis cuti. Perusahaan baru tanpa jenis cuti perlu tampilan kosong ("Mulai HRD").
- **TD-68** Saldo per karyawan (`annualLeft`) hanya diisi di detail dan Data saya, tidak di daftar Karyawan (dihitung per orang lewat buku besar).
- **TD-69** Hak subjek data UU PDP (ekspor dan hapus data karyawan yang keluar, masa simpan kehadiran) belum ada.
