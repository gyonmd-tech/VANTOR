# SDE — M11 HRD-2 Penggajian (C1–C6, v0.12.0)

## Keputusan saat implementasi
- Mesin hitung murni di `packages/payroll-core` (tanpa Nest/Prisma); API hanya menyiapkan masukan dan menyimpan hasil.
- Jenis dokumen approval `PAYROLL` (rencana menyebut `PAYROLL_RUN`; batas kolom `doc_type` 16 huruf dan pola modul lain pakai kode pendek).
- Aturan bawaan per perusahaan dibuat sekali bersama tabel tarif 2026: L1 Manajer HRD, L2 Manajer Keuangan, L3 Direktur bila gaji bersih ≥ Rp 500 jt. Pengaju tidak boleh menyetujui sendiri (M1a), jadi Staf HRD menyiapkan & mengajukan.
- Izin awal per peran (Manajer HRD semua + `core.approval.decide`, Staf HRD lihat & siapkan, Manajer Keuangan lihat, nominal, bayar) diberikan sekali per peran; penandanya di `core.settings` (`payroll.role_grants`), jadi izin yang dicabut admin tidak kembali.
- Nominal per orang disegel (`secret-box` + `HR_DATA_KEY`): profil, baris siklus, penyesuaian, item pembayaran. Total siklus berupa agregat dan tidak disegel. Audit tidak pernah memuat nominal per orang.
- Kehadiran dibaca lewat `HrPayrollFacade` (`hr/public`): hari kerja = hari berjadwal di luar libur; tanpa jadwal → kalender kerja 5/6 hari. Lembur dihitung dari menit lembur absensi ≥ minimum di pengaturan HRD, per 30 menit; hari tanpa shift/libur = hari istirahat.
- Siklus bulanan butuh periode absensi HRD tertutup (PY-R02); mingguan (pekerja harian) tidak. BPJS pekerja harian dipotong sekali sebulan, di minggu yang mulai tanggal 1–7, dengan dasar upah harian × 25/21.
- Desember dan bulan keluar memakai hitungan setahun (Pasal 17) dari siklus bulanan yang sudah disetujui tahun itu.
- Jurnal lewat outbox: `payroll.RunApproved` (beban gaji/lembur/tunjangan PPh/BPJS perusahaan ↔ utang gaji, utang PPh 21, utang BPJS, piutang karyawan, per cabang, tanggal akhir periode) dan `payroll.PaymentPaid` per tindakan "tandai dibayar" (utang gaji ↔ rekening kas/bank). Rencana menyebut `RunPaid`; per tahap lebih tepat karena pembayaran bisa dipecah.
- Akun baru: 2-1210 Utang BPJS, 2-1410 Utang PPh 21, 6-1110 Beban Lembur, 6-1120 Beban BPJS Perusahaan, 6-1130 Beban Tunjangan PPh 21 (+7 kunci pemetaan). `CoaSyncService` menambahkan akun/pemetaan yang belum ada ke perusahaan lama tanpa mengubah yang sudah ada.
- File bank dibuat saat diunduh (tidak disimpan) dan tercatat di audit.

## Utang teknis
- **TD-70** Tata letak file bank BCA/Mandiri/BRI/BNI mengikuti template CSV umum; wajib dicocokkan dengan kanal bank perusahaan (KlikBCA Bisnis, MCM, CMS, BNIDirect) sebelum dipakai sungguhan. Rekening sumber belum dicantumkan.
- ~~**TD-71**~~ Staf tanpa jadwal: aturan `fullDaysWhenUnscheduled` (bawaan aktif) — tunjangan harian dari hari kerja kalender, dengan peringatan di slip. Selesai v0.12.1.
- ~~**TD-72**~~ Jurnal: beban per cabang × departemen dengan memo `Dept. <nama>`; utang per cabang (jurnal belum punya kolom departemen). Selesai v0.12.1.
- ~~**TD-73**~~ Bila aturan HRD "lembur harus diajukan" aktif, lembur gaji = min(menit absensi, menit pengajuan LEMBUR yang disetujui, batas harian). Selesai v0.12.1.
- ~~**TD-74**~~ Seed demo golongan & profil — selesai di C5 (`seed-hr.ts` › `seedPayroll`).
- ~~**TD-75**~~ (selesai v0.12.1: `approverGaps` + peringatan merah di halaman siklus) Aturan approval bawaan memakai peran Manajer HRD; bila belum ada pengguna dengan peran itu (seperti DB demo), pengajuan gaji tidak bisa diputuskan. Perlu peringatan di halaman siklus/pengaturan approval bila peran penyetuju kosong.
- ~~**TD-76**~~ (selesai v0.12.1: mesin approval mengirim `core.ApprovalCancelled`; siklus gaji kembali ke draf) Membatalkan permintaan dari kotak Approval umum tidak memberi tahu modul pemilik (berlaku untuk semua jenis dokumen). Penggajian punya "Tarik pengajuan" yang juga memulihkan siklus; perlu event `ApprovalCancelled` di mesin approval.
- ~~**TD-77**~~ (selesai v0.12.1: event `PAYROLL_APPROVED`/`PAYROLL_PAID`, hanya jumlah orang) Kantor 3D: staf HRD/Keuangan bereaksi saat gaji dibayar (tanpa nominal) belum dibuat; butuh event timeline `payroll.PaymentPaid` di mart kantor.
- ~~**TD-78**~~ (selesai v0.12.1: `NavLeaf.module`) Menu sidebar "Slip gaji" (izin `attendance.self`) masih tampil saat modul Penggajian mati; halamannya menolak dengan pesan. Menu bawah HP sudah mengikuti saklar.
- **TD-79** Slip baru kini muncul di notifikasi Absensi (v0.12.1); push/WA ke HP belum ada (butuh kanal notifikasi platform).

## Slip di Absensi (C6)
- Slip tampil hanya untuk siklus yang gaji orangnya sudah **dibayar** (item pembayaran DIBAYAR), status siklus dibayar sebagian/dibayar/ditutup.
- PIN 6 angka (argon2) per karyawan; angka sama/berurutan ditolak; 5 kali salah → terkunci 15 menit; HR (`payroll.settings.manage`) bisa mereset.
- Asisten AI `slip_saya` sengaja tanpa nominal agar PIN tidak bisa dilewati lewat chat.

## Kasbon & pinjaman (v0.12.2)
- Pengajuan memakai `hr.requests` (jenis baru PINJAMAN, TUNDA) agar atasan & HR memutuskan di tempat biasa; HR mengirim `hr.PayrollRequestDecided`, Penggajian lalu mengajukan ke kotak Approval (docType LOAN, bawaan Manajer Keuangan, dibuat per tahap seperti PAYROLL).
- Nominal pinjaman & cicilan disegel (LN-R02). Nominal ikut di payload pengajuan HR supaya atasan tahu jumlahnya.
- Cicilan dicatat TERPOTONG hanya saat siklus disetujui (LN-R04); potongan sebagian → sisa jadi cicilan baru bulan berikutnya; tak terpotong sama sekali → digeser sebulan.
- Pelunasan memotong dari cicilan terakhir (tenor memendek, cicilan bulanan tetap).
- Karyawan keluar: batas gaji bersih 0% di siklus bulan keluar, semua sisa cicilan diambil; sisanya tetap BERJALAN dan tampil di "pinjaman karyawan keluar".
- ~~**TD-80**~~ Sisa cicilan karyawan keluar ikut dipotong dari THR/bonus di bulan keluar (v0.12.3).
- **TD-81** Pembatalan permintaan LOAN di kotak Approval oleh orang lain selain pengaju belum ada; pinjaman MENUNGGU_KEUANGAN hanya bisa dibatalkan pengaju (HR yang memutuskan tahap terakhir).

## THR & bonus (v0.12.3)
- Siklus THR/BONUS memakai mesin siklus gaji yang sama (cek, approval PAYROLL, pembayaran, slip, jurnal); hanya baris-barisnya dihitung oleh `irregularSlip` (tanpa BPJS, PPh selisih TER).
- Gaji bulan itu untuk selisih TER: baris siklus bulanan bulan bayar bila sudah ada; bila belum, perkiraan dari profil (pokok + tunjangan tetap + manfaat BPJS kena pajak) dan baris diberi peringatan.
- Unik "satu siklus per periode" dipindah dari indeks DB ke kode (bulanan/mingguan per periode, THR per hari raya); bonus boleh banyak per tanggal.
- Nilai target per orang disegel di `runs.meta.targetsEnc` (TB-R03).
- ~~**TD-82**~~ Siklus Desember yang dihitung sebelum THR Natal dibayar ditandai "perlu dihitung ulang" dan tidak bisa diajukan (v0.12.4, `runs.meta.annualRuns`).
- **TD-83** Pekerja harian tanpa riwayat siklus mingguan memakai upah harian × hari kerja sebagai upah THR (perkiraan).

## Laporan & pajak tahunan (v0.12.4)
- **Penanda basi Desember (TX-R04):**
  - Siklus bulanan yang menyelesaikan pajak setahun menyimpan daftar siklus yang dipakai di `runs.meta.annualRuns`.
  - Bila daftar siklus yang berlaku sekarang berbeda, siklus itu diberi penanda dan pengajuannya ditolak (`PAYROLL_RUN_STALE_CONFLICT`).
  - Persetujuan tidak diblokir; HR bisa menarik pengajuan lalu menghitung ulang.
- **TD-84:** laporan dihitung saat diminta dari baris gaji yang disegel; tidak ada tabel ringkasan teks terang (menyimpang dari spec, supaya nominal tidak tersimpan di luar segel). Cukup cepat untuk ratusan karyawan; tinjau ulang bila lambat.
- **TD-85:** kelengkapan 1721-A1 dinilai per orang:
  - celah di tingkat perusahaan menahan semua orang;
  - cabang tanpa NITKU menahan orang di cabang itu saja;
  - kekurangan pribadi menahan orang itu saja.
- **TD-86:** PPh yang sudah dipotong pemberi kerja sebelumnya dikreditkan sampai paling banyak pajak setahun (`owedAfterPrior`), jadi kelebihannya tidak dikembalikan perusahaan baru.
- **TD-87:** pemberi kerja sebelumnya diisi manual oleh HR; karyawan yang masuk kembali tidak diisi otomatis.
- **TD-88:** pegawai harian/mingguan (BP21) dan SPT Masa induk di luar cakupan; kolom templat Coretax belum diuji impor (perlu satu impor uji oleh pemilik).
- **Hak akses:**
  - pengaturan pemotong butuh `payroll.settings`;
  - pemberi kerja sebelumnya dan penerbitan 1721-A1 butuh `prepare` + `amounts`;
  - semua unduhan nominal butuh `amounts` dan dicatat di log akses.
