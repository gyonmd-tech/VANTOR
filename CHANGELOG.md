# Changelog

Semua perubahan penting dicatat di sini. Format mengikuti [Keep a Changelog](https://keepachangelog.com/id-ID/1.1.0/), dan versi mengikuti milestone (`v0.<M>.x`).

## [Unreleased]

## [0.12.4] — 2026-12-14 — Laporan penggajian & pajak tahunan (1721-A1)

### Ditambahkan
- **Penggajian › Laporan & pajak** (menu baru):
  - **Ringkasan:** tren biaya tenaga kerja 12 bulan dan sorotan perubahan besar (> 20% dan > Rp1 jt) dibanding bulan lalu, lengkap dengan penyebabnya.
  - **Biaya gaji:** per cabang, departemen, atau golongan untuk rentang bulan; per komponen (pokok, tunjangan, lembur, THR & bonus, BPJS perusahaan, tunjangan PPh), dengan banding bulan lalu dan unduhan Excel.
  - **BPJS:** iuran per program (Kesehatan, JHT, JP, JKK, JKM), bagian perusahaan dan karyawan, per cabang.
  - **PPh 21 masa:** per karyawan per bulan; unduh rekap Excel dan **templat Coretax BPMP**, bisa per cabang (NITKU).
  - **1721-A1:** daftar yang sudah dan belum terbit beserta alasannya; unduh **templat Coretax BPA1**, PDF per orang, atau semua PDF dalam ZIP.
- **1721-A1 otomatis:**
  - Terbit saat gaji Desember (atau gaji terakhir karyawan keluar) ditandai dibayar dan datanya lengkap; nomor urut per tahun.
  - Bila angkanya berubah sesudah terbit (misalnya bonus Desember), terbit **pembetulan** dengan nomor yang sama.
- **Cek kelengkapan data pajak:** NPWP perusahaan, penandatangan, NITKU cabang, NIK karyawan, dan PTKP. Unduhan Coretax dan penerbitan 1721-A1 ditahan sampai lengkap; daftar kekurangan menautkan ke tempat mengisinya.
- **Struktur & tarif › Pemotong pajak:** NPWP perusahaan, NITKU per cabang, penandatangan (NIK disegel), dan nomor bukti potong (tidak bisa mundur).
- **Profil gaji › Pemberi kerja sebelumnya:** penghasilan neto dan PPh 21 dari 1721-A1 kantor lama karyawan yang pindah tahun ini, dipakai di hitungan pajak Desember.
- **Slip gaji di HP:** kartu 1721-A1 per tahun dengan penanda baru, dibuka dengan PIN slip, ringkasan angka, dan unduh PDF.
- **Dasbor HRD:** kartu biaya tenaga kerja bulan terakhir, dibanding bulan sebelumnya.
- **Asisten AI:**
  - `biaya_gaji`: kelompok di bawah 3 orang disamarkan.
  - `pph21_masa`
  - `status_1721a1`

### Diubah
- **Hitungan setahun (Desember/bulan keluar):** ikut menghitung THR/bonus yang dibayar di bulan yang sama dan penghasilan dari pemberi kerja sebelumnya.
  - Kelebihan potong dari kantor lama tidak dikembalikan; yang dikembalikan hanya PPh yang dipotong perusahaan sendiri.
- **Siklus Desember yang angkanya basi** (misalnya THR Natal disetujui sesudah Desember dihitung) diberi spanduk "perlu dihitung ulang" dan tidak bisa diajukan sebelum dihitung ulang (TD-82 selesai).

### Catatan upgrade
- Jalankan migrasi; ada 1 migrasi baru (5 tabel di skema `payroll`).
- **Isi tab Pemotong pajak** sebelum Desember.
- **Kolom templat Coretax (BPMP/BPA1)** disusun dari templat DJP yang diketahui, belum diuji impor. Lakukan satu impor uji di Coretax sebelum dipakai rutin.

## [0.12.3] — 2026-12-09 — THR & bonus

### Ditambahkan
- **Agama karyawan** (opsional), dipakai hanya untuk THR per hari raya:
  - Diisi di form Tambah karyawan dan di panel Profil gaji.
  - Tampil di panel karyawan HRD.
- **THR per hari raya:**
  - **Pengenalan hari raya:** Idul Fitri, Natal, Nyepi, Waisak, Imlek dikenali dari kalender libur HRD.
  - **Usulan otomatis:** muncul di dasbor Penggajian 30 hari sebelumnya, lengkap dengan jumlah karyawan berhak dan karyawan yang agamanya belum diisi.
  - **Besaran:** masa kerja ≥ 12 bulan = 1× upah (pokok + tunjangan tetap), 1–12 bulan prorata, < 1 bulan tidak dapat.
  - **Pekerja harian:** memakai rata-rata upah bulanan 12 bulan terakhir.
  - **Pembayaran:** dibayar H-7 (bisa diatur), tanpa BPJS.
- **Bonus berbasis aturan** (Struktur & tarif › Bonus & THR):
  - **× bulan gaji:** per golongan, dengan masa kerja minimal.
  - **Kehadiran penuh:** untuk yang tanpa alpa (dan tanpa telat bila dipilih).
  - **Insentif target:** nilai per orang ditempel dari Excel saat membuat bonus.
  - **Insentif penjualan:** dari omzet salesman (faktur − retur) atau kasir (struk − retur), dengan tarif persen bertingkat per lapis.
- **Pratinjau bonus:**
  - Menunjukkan siapa dapat berapa beserta dasarnya, dan siapa yang tidak dapat serta alasannya.
  - Setelah itu dibayar lewat **siklus bonus** tersendiri, atau dimasukkan sebagai penyesuaian kena pajak ke **siklus bulanan yang masih draf**.
- **Siklus THR & bonus:** memakai alur yang sama dengan gaji (cek, persetujuan, pembayaran + file bank, slip di HP dengan PIN).
- **Asisten AI:** `thr_bonus_ringkas` (agregat tanpa nama, termasuk THR yang akan datang).

### Diubah
- **PPh 21 atas THR & bonus:** dihitung dengan selisih TER, yaitu TER atas (gaji bulan itu + THR/bonus) dikurangi TER atas gaji bulan itu. Gross-up mengikuti profil. Hitungan setahun Desember ikut memperhitungkan THR & bonus.
- **Jurnal:** THR & bonus dicatat ke akun baru **6-1140 Beban THR & Bonus**.
- **Karyawan yang keluar:** sisa cicilan kasbon/pinjamannya ikut dipotong dari THR/bonus di bulan keluar.
- **Jatah kasbon per tahun:** bisa diatur sampai 99×.

### Catatan upgrade
- Jalankan migrasi (`pnpm db:migrate` / `db:deploy`); ada 1 migrasi baru (kolom agama karyawan, data siklus THR/bonus, tabel aturan bonus).
- **Agama karyawan:** isi agar karyawan masuk siklus THR. Karyawan yang agamanya kosong tidak ikut dan ditandai di usulan.
- **Kalender libur HRD:** nama hari raya perlu memuat kata kuncinya (bisa diubah di Bonus & THR).

## [0.12.2] — 2026-11-28 — Kasbon & pinjaman karyawan

### Ditambahkan
- **Pengajuan dari HP** (Absensi › Ajukan › Kasbon):
  - Kasbon atau pinjaman, dengan batas yang langsung terlihat dan perkiraan potongan per bulan.
  - **Kasbon:** maks 50% gaji pokok, dipotong sekali di gaji berikutnya, 2× setahun.
  - **Pinjaman:** tanpa bunga, tenor sampai 12 bulan. Plafon menurut masa kerja: belum boleh di bawah 1 tahun, 2× gaji pokok untuk 1–3 tahun, 4× di atas 3 tahun.
  - Semua angka bisa diubah HR.
- **Persetujuan:** atasan (Tim saya) → HR (Penggajian › Kasbon & pinjaman) → Manajer Keuangan (kotak Approval, jenis "Kasbon & pinjaman karyawan").
- **Pencairan:**
  - Tunai atau transfer, dengan file bank BCA/Mandiri/BRI/BNI/CSV.
  - Status cair/gagal; yang gagal bisa dicairkan ulang.
  - Jurnal piutang karyawan ↔ kas/bank.
- **Cicilan otomatis di siklus gaji:**
  - Dipotong dalam batas gaji bersih; kekurangannya pindah ke bulan berikutnya saat siklus disetujui.
  - Karyawan yang keluar melunasi sisanya dari gaji terakhir, dan yang belum tertagih tetap tercatat sebagai piutang.
- **Tunda & pelunasan:**
  - **Tunda cicilan:** 1–2 bulan, 2× setahun, diajukan dari HP dan disetujui atasan lalu HR.
  - **Pelunasan lebih cepat:** dicatat Keuangan dan memotong dari cicilan terakhir.
- **Tampilan:**
  - **HRD › Penggajian › Kasbon & pinjaman:** keputusan HR, siap cair, pencairan diproses, berjalan dengan kartu pinjaman, selesai, dan peringatan pinjaman milik karyawan keluar.
  - **Tab aturan:** "Kasbon & pinjaman" di Struktur & tarif.
  - **HP › Gaji:** sisa, cicilan berikutnya, dan tombol tunda.
- **Asisten AI:**
  - `sisa_pinjaman_saya`: pinjaman milik penanya sendiri.
  - `pinjaman_karyawan`: ringkasan untuk HR/Keuangan, tanpa nama.

### Diperbaiki
- Aturan approval Penggajian di instalasi baru: tahap Manajer HRD kini dibuat begitu perannya ada (saat API menyala atau saat siklus diajukan), bukan hilang karena seed berjalan sebelum peran HR dibuat. Tahap yang dihapus admin tidak muncul lagi.
- E2E alur penuh Penggajian tidak lagi mengubah kata sandi akun demo `manajer.keuangan`.

### Catatan upgrade
- Jalankan migrasi (`pnpm db:migrate` / `db:deploy`); ada 1 migrasi baru (tabel pinjaman di skema `payroll`).
- Aturan approval bawaan "Kasbon & pinjaman karyawan" (Manajer Keuangan) dibuat otomatis begitu perannya ada.

## [0.12.1] — 2026-11-28 — Penyempurnaan Penggajian

### Ditambahkan
- **Peringatan penyetuju kosong:** halaman siklus memberi tahu bila tahap persetujuan belum punya pengguna, sebelum pengajuan macet.
- **Aturan staf tanpa jadwal:** tunjangan harian staf yang tidak absen dihitung dari hari kerja kalender (bisa dimatikan di Aturan hitung).
- **Kantor 3D:** staf HRD dan Keuangan bereaksi saat siklus gaji disetujui dan saat gaji dibayar (hanya jumlah orang, tanpa nominal).
- **Notifikasi slip:** slip gaji baru muncul di notifikasi Absensi.
- Jenis dokumen **Penggajian** di kotak Approval dan pengaturan aturan approval.

### Diubah
- **Lembur:** bila aturan HRD "lembur harus diajukan" aktif, gaji hanya membayar lembur yang disetujui, sampai batas harian.
- **Jurnal gaji:** beban dirinci per departemen (memo "Dept. …") di tiap cabang.

### Diperbaiki
- Membatalkan pengajuan dari kotak Approval kini mengembalikan dokumennya (termasuk siklus gaji) ke draf; sebelumnya siklus tetap terkunci.
- Menu "Slip gaji" disembunyikan saat modul Penggajian dimatikan.
- Kontras inisial avatar di halaman Penggajian.

## [0.12.0] — 2026-11-27 — Penggajian (HRD-2)

### Ditambahkan
- **Modul Penggajian** (Administrasi › Modul; butuh HRD dan Keuangan):
  - **Struktur gaji:** golongan dengan komponen tetap dan per hari hadir, metode PPh 21 gross atau gross-up.
  - **Profil gaji per karyawan:** gaji pokok atau upah harian, tanggal berlaku dengan riwayat, kepesertaan BPJS, dan alasan perubahan.
  - **Tarif bertanggal:** BPJS (Kesehatan, JHT, JKK per risiko, JKM, JP dengan batas upah), PTKP, TER A/B/C (PP 58/2023), dan Pasal 17. Setiap siklus menyimpan versi tarif yang dipakainya.
  - **Aturan hitung:** pembagi potongan alpa, potongan telat per menit, batas bawah gaji bersih, ambang selisih, dan hari kerja seminggu.
- **Siklus gaji:**
  - **Bulanan:** dihitung dari rekap kehadiran yang sudah dikunci HRD.
  - **Mingguan:** untuk pekerja harian.
  - **Isi hitungan:** prorata karyawan baru, uang makan per hari hadir, lembur PP 35/2021 (hari kerja dan libur), potongan alpa dan telat, BPJS, PPh 21 TER, serta hitungan setahun di Desember atau bulan keluar.
  - **Tanda cek otomatis:** selisih dari siklus lalu, rekening kosong, gaji bersih di bawah batas, karyawan baru atau keluar, profil kosong. Baris bertanda wajib dicek sebelum diajukan.
  - **Penyesuaian:** bonus atau potongan beralasan, lalu hitung ulang selama masih draf.
- **Persetujuan:**
  - **Alur:** lewat kotak Approval, dari Manajer HRD ke Manajer Keuangan; Direktur ikut menyetujui bila gaji bersih ≥ Rp 500 jt.
  - **Pemisahan tugas:** pengaju tidak boleh menyetujui sendiri.
  - **Tarik pengajuan:** siklus kembali ke draf.
- **Pembayaran:**
  - **Tahap:** transfer bank atau tunai, untuk semua orang atau orang terpilih, dari rekening kas/bank perusahaan.
  - **File bank:** BCA, Mandiri, BRI, BNI, atau CSV umum. File dibuat saat diunduh dan tidak disimpan.
  - **Status per orang:** dibayar atau gagal; yang gagal bisa dibayar ulang di tahap berikutnya.
  - **Status siklus:** dibayar sebagian atau dibayar, lalu siklus bisa ditutup.
- **Jurnal otomatis di Akuntansi:**
  - **Saat disetujui:** beban gaji, lembur, BPJS perusahaan, dan tunjangan PPh dicatat ke utang gaji, utang PPh 21, utang BPJS, dan piutang karyawan, per cabang.
  - **Saat dibayar:** utang gaji dilunasi dari rekening yang dipakai.
  - **Akun baru:** 2-1210, 2-1410, 6-1110, 6-1120, 6-1130. Akun dan pemetaan ini ikut ditambahkan ke perusahaan yang sudah berjalan.
- **Absensi › Gaji (HP):**
  - Slip muncul setelah gaji karyawan ditandai dibayar.
  - Dibuka dengan PIN 6 angka milik karyawan; terkunci 15 menit setelah 5 kali salah, dan HR bisa mereset PIN.
  - Tanda slip baru, rincian pendapatan dan potongan, grafik gaji bersih sebelumnya, dan Simpan PDF lewat cetak browser.
- **Asisten AI:**
  - `biaya_gaji_periode`: total per siklus dan per cabang, tanpa nama.
  - `slip_saya`: periode dan status slip sendiri, tanpa nominal; nominal tetap harus dibuka dengan PIN.
- **Data demo:** `db:seed:hr` mengisi 5 golongan dan profil gaji untuk karyawan demo.

### Keamanan
- Nominal per orang (profil, slip, penyesuaian, item pembayaran) disimpan terenkripsi dengan `HR_DATA_KEY`.
- Staf HRD melihat siklus tanpa nominal per orang; nominal utuh hanya untuk Manajer HRD dan Manajer Keuangan.
- Audit tidak pernah memuat nominal per orang; pengunduhan file bank tercatat.

### Catatan upgrade
- Jalankan migrasi (`pnpm db:migrate` / `db:deploy`); ada 2 migrasi baru (skema `payroll`).
- **Izin awal:** saat API dinyalakan, izin `payroll.*` diberikan sekali ke Manajer HRD (semua, plus memutuskan approval), Staf HRD (lihat, siapkan), dan Manajer Keuangan (lihat, nominal, bayar).
- **Tarif dan aturan persetujuan:** tarif 2026 dan aturan persetujuan bawaan dibuat sekali per perusahaan.
- **Penyetuju:** pastikan ada pengguna dengan peran Manajer HRD dan Manajer Keuangan; tanpa mereka, pengajuan gaji tidak bisa diputuskan.
- **File bank:** cocokkan formatnya dengan kanal bank perusahaan sebelum dipakai sungguhan (TD-70).

## [0.11.2] — 2026-11-22 — Perbaikan batas modul HRD

### Diperbaiki
- Pemeriksaan batas modul di CI gagal sejak v0.11.0:
  - Kantor 3D memakai bagian dalam modul HRD. Sekarang hanya lewat `hr/public`, dan modul HRD terdaftar global seperti modul bisnis lain.
  - Dua impor melingkar di dalam HRD sudah diputus.
- Tidak ada perubahan perilaku.

## [0.11.1] — 2026-11-20 — Revisi tampilan HRD

### Diubah
- **Dasbor HRD:**
  - 6 kartu ringkasan berikon yang bisa diklik ke halaman terkait.
  - Grafik kehadiran 7/14/30 hari dengan angka saat kursor diarahkan.
  - Kehadiran per cabang, cuti minggu ini, dan papan keterlambatan.
  - Tabel per departemen yang bisa diurutkan, dan komposisi karyawan.
  - Daftar tugas dan agenda.
- **Karyawan:**
  - Tab tampilan bergeser dengan panah.
  - Halaman tabel bernomor di tengah.
  - Kolom cari dan pilihan filter terlihat jelas tanpa garis hitam ganda.
  - Baris menyorot saat kursor diarahkan.
  - Panel detail memakai panah kiri/kanan, bukan scroll samping.
- **Organisasi:**
  - Bagan bisa digeser dengan menyeret dan di-zoom (Ctrl + scroll atau tombol), tanpa scrollbar.
  - Latar bintik-bintik.
  - Kartu unit menampilkan kepala unit, kursi terisi, dan campuran status karyawan.
  - Garis pelaporan menyala saat unit disorot.
- **Jadwal shift:**
  - Ringkasan dengan cakupan per hari, jenis pelanggaran, dan distribusi shift.
  - Header hari menampilkan cakupan pagi/siang.
  - Sel libur bisa langsung diatur.
  - Baris staf per jam berlabel jam.
- **Kehadiran:**
  - Pilih tanggal lewat kalender, plus pintasan Kemarin dan Minggu lalu.
  - Grafik arus kedatangan dengan garis kumulatif, puncak, dan median.
  - Kehadiran per cabang bisa diklik untuk menyaring.
  - Lini waktu dengan panduan "Cara membaca" (jadwal, terlambat, jam kerja, masih bekerja, lembur).
  - Kartu panel kanan selebar kolomnya.
- **Rekap & tutup periode:**
  - Pilih bulan lewat kalender, dengan pintasan Bulan lalu dan Bulan ini.
  - Persentase kesiapan tutup periode.
  - Grafik kehadiran dan keterlambatan harian.
  - Baris "Kehadiran harian" di bawah kalender.
  - Pilihan tampilan Bermasalah / Semua.
- **Cuti & lembur:**
  - Tabel pengajuan di atas, dengan alur Atasan → HR bertanda dan saldo sebelum/sesudah.
  - Kalender tim dengan jumlah orang cuti per tanggal.
  - Buku saldo bergaya garis waktu.
  - Lembur aktual dibandingkan dengan yang sudah diajukan.
  - Perubahan data lama → baru.
- **Pengaturan HRD:**
  - Ringkasan hal yang perlu perhatian.
  - Menu dikelompokkan dan bisa dicari.
  - Kepala bagian berikon.
  - Isian angka dengan tombol − / +.
  - Bilah simpan yang menunjukkan perubahan belum disimpan.
- **Log akses data:**
  - Catatan dikelompokkan per hari dan bisa dicari.
  - Grafik 7 hari.
  - Kartu jenis data yang dibuka, bisa diklik untuk menyaring.
- **Panduan mulai:**
  - Langkah dalam garis waktu dengan label "berikutnya".
  - Perkiraan sisa waktu dan tombol lanjut ke langkah berikutnya.
- **Ikon:**
  - Emoji dan simbol teks di halaman HRD dan Absensi diganti ikon yang konsisten.
  - Semua tombol, kartu, dan baris punya efek saat kursor diarahkan.

### Diperbaiki
- Halaman di ruang kerja yang memakai pembatas modul sempat tampil dua kali di halaman (tersembunyi) saat dimuat.
- Garis fokus ganda di kolom cari dan pilihan filter.

## [0.11.0] — 2026-11-19 — M10 HRD & Absensi

### Ditambahkan
- **Ruang kerja HRD** (untuk HR):
  - **Karyawan:** daftar dengan tampilan tersimpan, panel detail, dan karyawan baru dengan pemeriksaan rekrut ulang lewat NIK. Tombol **Buatkan akun** membuat login karyawan; kata sandi sementara hanya tampil sekali.
  - **Organisasi:** departemen dan jabatan.
  - **Jadwal shift:** perubahan HR jadi draf dulu, ada "Salin minggu lalu", lalu **Terbitkan**. Karyawan hanya melihat jadwal yang sudah terbit.
  - **Kehadiran:** papan hari ini, mesin absensi, dan koreksi oleh HR dengan alasan.
  - **Rekap & tutup periode:** atasan mencentang timnya, HR mengonfirmasi alpa, lalu bulan dikunci.
  - **Cuti & lembur:** persetujuan tahap HR, catat cuti atas nama karyawan, buku saldo dan penyesuaian beralasan.
  - **Pengaturan HRD:** jenis cuti, aturan absen, lokasi dan radius cabang, kalender libur, shift, lembur, alur persetujuan, kolom tambahan, mesin absensi.
  - **Log akses data sensitif.**
- **Ruang kerja Absensi** (HP karyawan):
  - **Absen** dengan lokasi dalam radius cabang dan cek wajah 3 kali. Di luar lokasi wajib alasan. Absen tanpa sinyal disimpan lalu dikirim.
  - **Jadwal saya** dan **Riwayat absen**.
  - **Ajukan:** cuti dan izin dengan kalender dan sisa saldo, lembur, tukar shift dengan rekan, dan koreksi absen.
  - **Data saya:** perubahan HP, email, alamat, atau rekening baru berlaku setelah dicek HR. Ada pemberitahuan.
  - **Tim saya** untuk atasan: tim hari ini, lalu setujui atau tolak dengan alasan wajib.
- **Alur persetujuan:** rekan (untuk tukar shift), lalu atasan, lalu HR bila aturan memintanya (misalnya cuti lebih dari 3 hari). Saldo cuti ditahan selama menunggu, terpakai saat disetujui, dan dikembalikan saat ditolak atau dibatalkan. Status profil berubah otomatis ke **Cuti** selama cuti berlaku.
- **Mesin absensi:**
  - API penerima dengan token per mesin; token tampil sekali dan bisa diganti.
  - Impor file CSV atau ZKTeco `attlog`.
  - Data ganda diabaikan. ID mesin yang belum dipetakan disimpan dulu dan masuk sebagai absen setelah dipetakan.
- **Data sensitif terlindungi:**
  - NIK, NPWP, rekening, dan alamat disimpan terenkripsi dan tampil tersamar.
  - Membuka nilai utuh mengikuti peran, kadang wajib alasan, dan selalu tercatat di log akses.
  - Foto selfie absen dihapus otomatis setelah 90 hari (bisa diatur).
- **Administrasi › Modul:** nyalakan atau matikan modul perusahaan (termasuk HRD dan Absensi). Menu, halaman, API, dan alat Asisten AI ikut, dan ketergantungan antarmodul dijaga.
- **Asisten AI:** pertanyaan baru tentang kehadiran hari ini, cuti tim, sisa cuti saya, jadwal saya, dan kontrak yang segera habis. Data karyawan tidak dikirim ke layanan AI; nama hanya tampil di tabel jawaban.
- **Kantor 3D:**
  - **Ruangan baru:** ruang kerja petak, ruang HRD dan wawancara, lobi dengan mesin absen, kantin, ruang olahraga, dan kamar mandi.
  - **Skin karakter:** rambut dan hijab, baju, aksesori.
  - **Lima tema** dengan cahaya yang mengikuti jam.
  - **Staf HRD** bereaksi saat cuti disetujui, jadwal terbit, dan periode dikunci; meja karyawan yang cuti tampak kosong.
- **Data demo HRD:** `pnpm db:seed` sekarang juga mengisi departemen, ±50 karyawan dengan data pribadi palsu, shift, jadwal, absen 60 hari, satu mesin absensi, jenis cuti, dan beberapa pengajuan.

### Catatan upgrade
- Jalankan migrasi (`pnpm db:migrate` / `db:deploy`); ada 7 migrasi baru (skema `hr` dan `core.company_modules`).
- **Produksi wajib mengisi `HR_DATA_KEY`** (lihat `.env.example`). Tanpa kunci ini, data sensitif karyawan tidak bisa disimpan atau dibuka (`HR_KEY_MISSING`). Simpan cadangan kunci ini; kalau kunci hilang, data yang terenkripsi tidak bisa dibuka lagi.
- Peran bawaan **Manajer HRD, Staf HRD, Atasan, Karyawan** dibuat otomatis saat API dinyalakan. Peran yang sudah ada tidak diubah.


## [0.10.2] — 2026-11-16 — Revisi tampilan

### Diubah
- **Sidebar mengambang**: panel bersudut besar yang bisa diciutkan menjadi dok ikon dengan animasi halus (pilihan diingat). Susunan baru: logo, ruang kerja, cari menu (Ctrl K), menu dengan ikon sendiri-sendiri, lalu **Tanya AI** dan akun di bawah. Item aktif bersorot lime.
- **Pindah ruang kerja dari sidebar**: klik ruang kerja aktif untuk membuka daftar semua ruang kerja Anda di tempat, tanpa pindah halaman.
- **Panel Tanya AI** di semua halaman, layar kasir, dan halaman sopir: kini mengambang di kanan, halaman di belakangnya terkunci (tidak ikut ter-scroll), Esc atau klik latar menutupnya, dan percakapan tetap ada saat panel dibuka lagi. Ada tombol Riwayat, Percakapan baru, dan Buka halaman penuh; pintasan **Ctrl J**. Contoh pertanyaan mengikuti ruang kerja yang sedang dibuka.
- **Halaman Asisten AI**: riwayat pindah ke kanan (dikelompokkan per hari, bisa dicari), halaman pas satu layar — hanya percakapan yang bergeser. Jawaban lebih rapi: langkah yang dijalankan dan lamanya, tabel di kartu abu-abu, sumber sebagai chip yang bisa diklik, tombol salin, saran pertanyaan lanjutan. Kotak tanya polos tanpa garis.
- **Logo Asisten AI** baru: gelembung indigo dengan bintang lime.
- **Kantor 3D**: mode **layar penuh** tanpa sidebar (tombol atau tombol **F**, keluar dengan Esc). Semua kontrol dalam satu bar di atas scene; pilihan tanggal dan toko memakai pilihan standar aplikasi (sebelumnya tampil kosong); angka KPI menampilkan "–" sampai data termuat; panel HUD seragam; narator dengan logo Asisten AI dan tombol **Tanya Vantor AI**. Halaman pas satu layar, narator tidak lagi terpotong.
- **Huruf dan warna mengikuti design system Vantor**: Inter untuk antarmuka, JetBrains Mono untuk nomor dokumen dan kode; warna kartu Toko dan Kasir serta grafik Analitik diselaraskan.

### Diperbaiki
- Halaman di belakang panel Tanya AI masih bisa di-scroll.
- Kotak tanya Asisten AI menampilkan kotak hitam saat diklik.

## [0.10.1] — 2026-11-16 — M9b Asisten AI

### Ditambahkan
- **Asisten AI** (ruang kerja baru, menu `/assistant`, untuk semua karyawan): tanya data perusahaan dengan bahasa sehari-hari — penjualan, produk & pelanggan teratas, stok dan stok kritis, umur piutang, piutang per pelanggan, toko, pengiriman hari ini, status dokumen per nomor (SO, faktur, PO, penerimaan barang, trip). Jawaban berupa teks + tabel dari data sebenarnya + "Sumber · data per …" + tombol **Buka ›** ke halamannya, 👍/👎, riwayat percakapan, contoh pertanyaan sesuai izin, sisa kuota hari ini. Asisten hanya membaca dan memakai izin serta cabang si penanya.
- **Tombol Tanya AI**: panel samping dari semua halaman aplikasi (juga header HP), layar kasir, halaman sopir, dan **Tanya Vantor AI ›** di narator Kantor 3D. Kasir dan sopir tetap langsung ke layar kerjanya setelah masuk.
- **Administrasi › Asisten AI**: pilih layanan AI — Claude (Opus/Sonnet/Haiku 5.5) atau layanan kompatibel OpenAI apa pun (layanan gratis seperti Gemini, model lokal); API key disimpan terenkripsi dan tidak pernah ditampilkan lagi; **Uji koneksi** (termasuk apakah model bisa memakai alat); harga per 1 juta token untuk menghitung biaya dalam Rupiah; batas per orang per hari dan batas perusahaan (anggaran Rp untuk model berbayar, jumlah pertanyaan untuk model gratis); peringatan bila layanan berjalan di luar server. Tab **Pemakaian** (30 hari: pertanyaan, token, biaya, per orang, 👍/👎, perkiraan biaya bulanan di tiap model Claude) dan **Log pertanyaan** (saring orang/tanggal/👎, rincian langkah alat, hapus). Log disimpan 90 hari.

### Diperbaiki
- Sesi yang sudah kedaluwarsa tidak lagi membuat halaman pilih ruang kerja kosong — langsung ke halaman masuk.

### Teknis
- Modul API `assistant`: `POST /api/v1/assistant/ask` (Server-Sent Events), riwayat, umpan balik, kuota, dan endpoint Admin; registri alat per modul (modul baru cukup mendaftarkan alatnya); adaptor `@anthropic-ai/sdk` + adaptor kompatibel OpenAI; tabel `core.ai_settings`, `core.ai_conversations`, `core.ai_messages`; variabel `.env` baru `AI_SETTINGS_KEY` (kunci enkripsi API key).
- Proxy `/api` web menunggu sampai 150 dtk (jawaban multi-langkah).
- `apps/api/scripts/assistant-trial.mjs`: uji nyata dengan penyedia sungguhan.

## [0.10.0] — 2026-11-16 — M9a Kantor 3D

### Ditambahkan
- **Kantor 3D** (ruang kerja baru "Kantor 3D", menu `/office`; untuk Direktur, manajer, dan Admin): perusahaan sebagai kantor 3D bergaya pixel — gudang dengan rak, halaman armada dengan truk, toko, ruang Purchasing, Keuangan, Direktur, dan gedung kantor pusat (lobi, ruang kerja terbuka, ruang rapat, pantry, musholla, lounge, ruang server). Mode gambar HD / Halus / Retro.
- **10 peran** dengan seragam dan papan nama (Direktur, Purchasing, Keuangan, Kasir, Staf Gudang, Sopir, Salesman, Manajer Ops, Admin Penjualan, Admin Sistem), plus pembeli dan staf kantor.
- **Putar ulang sehari** (Replay): pilih tanggal (dengan tanda Natal, Lebaran, gajian, dll.) dan toko, putar ×60 sampai ×3600, geser jam, lompat ke kejadian berikutnya. Truk berangkat & kembali mengikuti trip, rak naik-turun mengikuti penerimaan dan penjualan, antrean kasir mengikuti struk per jam, kertas PO dan lampu stok kritis di meja Purchasing.
- **Pantau langsung** (Live): kejadian baru (penerimaan barang, trip, sesi kasir, PO, faktur, struk) tampil saat terjadi.
- **HUD game**: jam, omzet/struk/antrean/PO/trip/stok kritis, misi hari ini, daftar Tim (klik → kamera mengikuti orangnya + kartu dengan tombol ke halaman modulnya), narator yang menceritakan kejadian penting, minimap. Klik ruangan juga membuka modulnya. Tampilan HP: panel di bawah layar 3D.

### Teknis
- `GET /api/v1/events/stream` (Server-Sent Events) dan `GET /api/v1/office/replay`, hanya-baca, tersaring per cabang, tanpa data pribadi; mart dbt `mart_office_timeline`.

## [0.9.0] — 2026-11-16 — M8 Data Platform, Analitik & Ruang kerja

### Ditambahkan
- **Pilih ruang kerja setelah masuk** (`/start`): kartu Gudang, Purchasing, Penjualan grosir, Distribusi, Toko, Kasir, Keuangan, Analitik, Administrasi — masing-masing dengan warnanya sendiri dan hal yang "perlu perhatian". Hanya muncul untuk orang dengan lebih dari satu ruang kerja; pilihan terakhir diingat (juga di perangkat lain) dan bisa langsung dibuka saat masuk.
- **Menu samping mengikuti ruang kerja** yang sedang dipakai, dengan tombol pindah di kepalanya.
- **Menu Analitik** (data dari dbt, "Data per …"): **Penjualan** (tren grosir vs toko, musiman Ramadan, produk teratas, ABC/XYZ, margin per kategori, pelanggan teratas), **Stok** (nilai, hari persediaan, umur, stok lambat/mati), **Piutang & kas** (umur piutang, pelanggan berisiko + saran limit, arus kas), **Toko & kasir** (peta jam × hari, anomali kasir skor z, metode bayar), **Pengiriman** (ketepatan, alasan penolakan, sopir, biaya per rupiah terkirim). Pilihan periode dan ekspor CSV.
- **Strip ringkasan** di halaman daftar PR, PO, tagihan supplier, SO, faktur, trip, stok, transfer, dan sesi kasir: angka hari ini + grafik tren kecil.
- **Forecast & usulan min/max**: permintaan per produk per lokasi (musiman, Lebaran, rentang 80%), usulan min/max dikirim tiap run dan diputuskan Manajer Operasional/Direktur di Analitik › Stok (setujui/tolak, kedaluwarsa 14 hari, tercatat di audit); akurasi forecast (MAPE) ditampilkan.
- **Simulator bisnis** (`uv run sim`, sampai 12 bulan; demo saat ini ± 2 bulan Nov 2025 – Jan 2026) lewat API di database demo terpisah: pembelian, gudang, grosir & pengiriman, 3 toko, keuangan dan tutup buku bulanan — semua aturan bisnis berlaku; bisa dihentikan dan dilanjutkan.
- **Pipeline dbt** (`uv run analytics-dbt`): schema `analytics` dengan uji data dan rekonsiliasi ke sumber.

### Diubah
- Setelah masuk, orang dengan beberapa ruang kerja diarahkan ke halaman pilih ruang kerja atau ruang kerja terakhirnya (sebelumnya selalu ke Dashboard).
- Semua tanggal bisnis di server memakai satu jam bisnis (dasar simulasi; perilaku normal tidak berubah).

### Diperbaiki
- **Waktu tersimpan 7 jam lebih awal** di server database yang zona waktunya bukan UTC (mis. Asia/Bangkok): koneksi kini selalu UTC. Tampilan aplikasi tidak berubah, tetapi laporan per jam & tanggal di Analitik kini tepat. Data yang tersimpan sebelum perbaikan tetap bergeser.
- **Tutup buku bisa gagal** karena selisih pembulatan kecil antara buku besar persediaan dan buku stok yang menumpuk tiap bulan: nilai stok tiap dokumen kini dibulatkan sekali.

## [0.8.2] — 2026-11-14 — M7c POS perangkat & kontrol

### Ditambahkan
- **Profil perangkat per terminal** (Toko › Terminal & pembayaran): printer browser, browser senyap (kiosk), ESC/POS lewat USB atau serial, atau simulator; potong kertas & laci saat tunai; layar pelanggan; timbangan; EDC.
- **Struk thermal ESC/POS**: struk & retur dari satu dokumen (`ReceiptDoc`) dengan QR nomor struk, langsung ke printer USB/serial; gagal cetak → struk tetap tersimpan dan bisa dicetak lewat browser. **Laci** terbuka otomatis saat ada tunai, setiap buka laci tercatat.
- **Layar pelanggan**: monitor kedua di PC kasir (jalan juga saat offline) atau tablet terpisah yang dipasangkan lewat kode QR — belanjaan, total, hemat, kembalian, "Terima kasih".
- **Barang timbang**: produk "dijual per timbang", panel Timbang membaca timbangan (atau ketik berat — tercatat manual); **barcode timbang EAN-13** (awalan 2, PLU, berat atau harga; format di Pengaturan) ditolak bila digit kontrol salah.
- **Scan kamera** (browser yang mendukung) dan bunyi berhasil/gagal untuk setiap scan.
- **EDC**: tombol Kirim ke EDC saat bayar debit/kartu (simulator: Setujui/Tolak/Waktu habis), nomor referensi terisi otomatis.
- **Simulator perangkat** di kasir: struk yang tercetak, status laci, berat timbangan, jawaban EDC — untuk demo & latihan tanpa perangkat.
- **Retur tanpa struk** (Retur › Tanpa struk): harga bersih terendah 30 hari di toko itu (atau harga ritel), selalu PIN Kepala Toko, maks. Rp 200.000 per retur & 3 per kasir per hari, refund tunai/voucher.
- **Void tercatat**: hapus baris, kurangi qty, batal keranjang — online maupun offline, tidak bisa dihapus.
- **Kontrol kasir** (Toko › Laporan toko): per kasir per hari — void, batal keranjang, retur tanpa struk, diskon manual, berat manual, selisih laci — dengan tanda otomatis bila lewat ambang, plus rincian. Strip Toko di dashboard menampilkan **Kasir ditandai**.
- **Pengaturan › Kasir toko**: semua aturan kasir (wewenang diskon, laci, retur, ambang kontrol, format barcode timbang) kini bisa diubah dari layar.
- `uv run seed-pos --days 14`: riwayat dua minggu per toko lewat sinkron offline, dengan satu kasir yang ditandai; `seed-pos` biasa menambah batal keranjang & retur tanpa struk hari ini.
- README: panduan perangkat kasir & cetak kiosk (`--kiosk-printing`).

## [0.8.1] — 2026-11-13 — M7b POS Kasir offline

### Ditambahkan
- **Kasir tetap jalan tanpa internet** (`/pos`): hari terminal, sesi laci, struk tunai & non-tunai (QRIS/debit/kartu/e-wallet/transfer dengan nomor referensi), diskon dengan PIN Kepala Toko, retur struk terminal itu (7 hari, tunai/metode asal), ambil ke brankas, kas kecil dengan foto, tutup sesi & hari — semua tersimpan di perangkat dan terkirim otomatis saat internet kembali.
- **Buka ulang tanpa internet**: service worker menyimpan halaman kasir; PC dinyalakan ulang saat offline tetap bisa berjualan sampai **24 jam** sejak sinkron terakhir, lalu kasir terkunci sampai tersambung.
- **PIN kasir** (Profil › Keamanan): kasir masuk dan serah-terima sesi offline dengan PIN; perangkat hanya menyimpan bahan kunci yang terbuka dengan PIN (bukan hash PIN atau kata sandi).
- **Penanda status** di kasir: Online · Offline (n menunggu kirim, sisa jam) · Menyinkronkan.
- **Jatah nomor struk per terminal** (blok 500, mis. `TK-BKS-K1-000501`): nomor offline langsung menjadi nomor resmi.
- **Perlu dicek** (Toko › Sesi & struk): selisih harga, PIN offline yang tidak bisa dibuktikan, sesi bentrok, retur melebihi sisa, nomor di luar jatah, paket kedaluwarsa, kiriman yang ditolak — transaksi tetap sah; Kepala Toko menandai beres dengan catatan. Jumlahnya tampil di strip Toko dashboard.
- Terminal kasir menampilkan sinkron terakhir, antrean di perangkat, dan sisa nomor.
- `uv run seed-pos --offline`: satu sesi offline per toko lewat kiriman bertanda tangan (dengan satu selisih harga).

### Diubah
- Aturan harga, promo, total, pembayaran, retur, dan laci pindah ke paket bersama `@vantor/pos-core` — server dan kasir di browser memakai kode yang sama.
- `/pos` bisa dibuka tanpa sesi login (perangkat aktif bekerja offline); aktivasi tetap butuh login.

### Diperbaiki
- Build produksi web gagal di halaman Audit log (pemilih tanggal tanpa Suspense) — juga memblokir image demo Docker.

## [0.8.0] — 2026-11-13 — M7a POS Kasir (online)

### Ditambahkan
- **Layar kasir `/pos`** (layar penuh, keyboard & scanner): aktivasi terminal dengan kode sekali pakai, buka hari & sesi laci (hitung pecahan), scan barcode/kode, cari produk (F2), qty (F4), diskon (F6), pelanggan grosir (F8), bayar (F10); harga, promo, bonus & PPN dihitung server; pembayaran campuran tunai/QRIS/debit/kartu kredit/e-wallet/transfer/voucher; kembalian hanya dari tunai; cetak struk & cetak ulang.
- **Pelanggan grosir di kasir**: harga grosir per DUS, **bon** (piutang) dengan cek limit kredit & tunggakan; lewat limit → PIN Kepala Toko.
- **PIN Kepala Toko** (Profil → Keamanan): diskon di atas batas kasir, retur ≥ Rp 100.000, cash drop, kas kecil, lewat limit kredit. PIN salah 5× → terkunci 15 menit.
- **Sesi laci per kasir**: serah-terima antar kasir di terminal yang sama, cash drop ke brankas, tambah modal, kas kecil dengan foto bukti, **X report**, tutup sesi dengan hitung pecahan & selisih (di atas Rp 50.000 wajib catatan + verifikasi), tutup hari dengan **laporan Z**.
- **Retur kasir**: dengan atau tanpa struk, kondisi baik (kembali ke rak jual) / rusak (karantina toko), refund tunai, voucher, metode asal, nota kredit (bon) atau **tukar barang**; voucher belanja dengan masa berlaku.
- **Menu Toko** (Kepala Toko, Manajer Ops, keuangan): Terminal & penyedia pembayaran (MDR, rekening pencairan), Sesi & struk (verifikasi, **tutup paksa** sesi, cari & cetak ulang struk), Uang toko (saldo brankas, setoran ke bank, pencairan QRIS/EDC dengan MDR), Laporan (penjualan per metode/kasir/jam, override PIN); strip Toko di dashboard.
- **Akuntansi POS**: satu jurnal ringkas per sesi (penjualan, PPN, piutang EDC/QRIS, voucher, bon, retur, HPP, cash drop, kas kecil, selisih), jurnal modal awal, setoran, dan pencairan; akun baru 2-1600 Utang Voucher & 6-1900 Beban MDR; checklist tutup periode: sesi kasir terbuka (memblokir), Kas Laci, Piutang EDC/QRIS, Utang Voucher.
- Peran **Kasir** dengan akun demo `kasir.bks`, `kasir.cbt`, `kasir.tmb`; 2 terminal per toko; 6 penyedia pembayaran. Akun kasir langsung ke `/pos` setelah masuk.
- Data dummy `uv run seed-pos`: satu hari dagang di 3 toko (hari ini).
- **Demo Docker Compose** `infra/demo/` (PostgreSQL, migrasi + seed, API, web, profil `data` untuk data dummy).

### Diubah
- Sinkron izin saat API start memakai batas waktu transaksi 60 detik (API sempat gagal start di mesin sibuk).
- ADR-006 (POS online) digantikan ADR-025 (POS offline-first; offline penuh menyusul di M7b v0.8.1).

### Profil, halaman masuk & brand (sudah di main sebelum M7a)

#### Diubah
- **Palet brand Vantor** diterapkan ke seluruh UI (token `globals.css`, terang & gelap): latar `#F4F5F8`, panel putih, kartu dalam `#ECEEF3`, ink `#0F141B`, teks redup `#5B6270`, garis `#D9DCE4`, aksen lime `#A3D30F` (hanya sebagai latar, teks di atasnya selalu ink), status sukses/peringatan/bahaya/info dari brand kit. Halaman masuk dan warna identitas Limau/Malam ikut disesuaikan. Font (Inter/JetBrains Mono) dan radius belum diubah.

#### Ditambahkan
- **Profil saya** (`/account`): banner identitas (motif × warna, atau foto banner 4:1) + foto profil (atau monogram berwarna), status kerja (Bertugas/Istirahat/Cuti sampai tanggal), motto & keahlian, statistik bulan ini (dokumen diproses, approval diputuskan + rata-rata jam, hari aktif, masuk terakhir), tab Ringkasan · Aktivitas · Akses & cabang · Keamanan · Preferensi.
- **Ubah tampilan**: pilih motif & warna (atau acak), unggah foto profil (dipotong 400×400 di browser) dan foto banner; **Edit profil**: motto, keahlian, telepon, status.
- Keamanan: daftar perangkat aktif + keluarkan sesi lain; ganti password pindah ke tab Keamanan. Preferensi notifikasi tersimpan per pengguna.
- Kartu pengguna di sidebar memakai avatar identitas dan menuju profil; menu "Akun saya" → "Profil saya".
- Data demo: profil per peran (motif, warna, motto, keahlian, tanggal bergabung) di `prisma db seed`.
- **Halaman masuk baru** (web & mobile, desain canvas 10–12): latar lembut berwarna merek, kartu putih di tengah, tampilkan/sembunyikan kata sandi, pesan salah sandi dengan **sisa percobaan**, **hitung mundur** saat terkunci sementara, info "Lupa kata sandi?" (reset oleh Admin IT), status server.
- **Ingat perangkat ini**: perangkat menyimpan daftar akun (nama, peran, warna — tanpa kata sandi), sehingga masuk berikutnya cukup "Halo lagi, …" + kata sandi; bisa ganti akun atau menghapus akun dari perangkat.
- API: galat domain menyertakan `meta` (login: `attemptsLeft`, `retryAfterSec`).
- **Logo resmi Vantor** dari brand kit di sidebar, header mobile, dan halaman masuk; favicon, ikon aplikasi (apple-touch, 192/512, maskable), manifest, gambar OG, `theme-color`.

#### Diubah
- Label "Password" di halaman masuk menjadi "Kata sandi".

#### Diperbaiki
- File statis (logo, ikon, manifest) tidak lagi dialihkan ke halaman masuk oleh proxy.
- Statistik profil membaca tabel `core.audit_log` (sebelumnya salah nama → 500).

## [0.7.0] — 2026-11-12 — M6 Distribusi

### Ditambahkan
- Menu **Distribusi**: Pick list, Trip pengiriman, Armada & kru, Laporan distribusi; strip Distribusi di dashboard (Dispatcher, Kepala Gudang, Manajer Ops, Direktur, keuangan).
- **Armada & kru**: kendaraan (nopol, jenis, cabang, kapasitas dus & kg), sopir & kenek, akun sopir untuk `/driver`. Peran baru **Dispatcher** dan **Sopir**; user demo `dispatcher`, `sopir.1`, `sopir.2`; 4 armada, 6 sopir, 3 kenek.
- **Pick list**: surat jalan draf dari satu gudang → baris urut rak; **Diambil** memindah stok & reservasi ke STAGING, **Ganti** batch/rak (produk & gudang sama, belum ED, stok tersedia, alasan wajib), **Kurang** (qty surat jalan dikurangi, sisa SO tetap terbuka), **Batal** (barang kembali ke rak). Layar besar untuk HP gudang + cetak.
- **Trip**: armada, sopir, kenek, uang jalan; drop berupa surat jalan siap muat, **transfer ke toko**, **jemput retur penjualan**, **jemput PO** (tanda "Dijemput armada" di PO); urutan drop bisa diubah; peringatan muatan melebihi kapasitas.
- **Berangkat** satu transaksi: surat jalan keluar dari STAGING (HPP), transfer jadi dalam perjalanan, uang jalan dari kas kantor ke **Kas Sopir**.
- **Konfirmasi drop** oleh sopir atau Dispatcher (atas nama sopir): penuh / sebagian / ditolak dengan alasan, nama penerima, **foto**, **tanda tangan**, **GPS** (bila diizinkan); faktur otomatis dari qty diterima; barang ditolak kembali ke STAGING saat trip pulang.
- **Pelanggan COD**: barang hanya diserahkan bila dibayar sebesar faktur (tunai/giro); SO pelanggan COD tidak dicek limit kredit. Sopir bisa **menagih faktur** pelanggan di drop (tunai → Kas Sopir, giro → Giro Diterima).
- **Halaman sopir `/driver`** (HP, tanpa sidebar): trip saya, Berangkat, drop berurutan (alamat, telepon, total, COD), konfirmasi, tagih, biaya, Sudah pulang. **Mode offline**: konfirmasi, tagihan, dan biaya disimpan di HP dan dikirim ulang otomatis ("3 aksi menunggu sinyal"); server idempoten per `clientOpId`; bentrok masuk daftar **Perlu dicek** Dispatcher.
- **Biaya perjalanan** (BBM, tol & parkir, lainnya) dengan foto struk; ≥ Rp 500.000 (bisa diubah di Pengaturan) perlu approval Manajer Operasional; ditolak = tanggungan sopir.
- **Tutup trip** (Staf/Manajer Keuangan): wajib setor = uang jalan − biaya sah + tagihan tunai; selisih wajib alasan → kurang ke **Piutang Karyawan**, lebih ke Pendapatan Lain-lain; jurnal biaya pengiriman per jenis.
- Checklist tutup buku: **Kas Sopir = uang di trip yang belum ditutup**. Akun baru: Kas Sopir (1-1170.nn), Piutang Karyawan, BBM / Tol & Parkir / Beban Pengiriman Lain-lain.
- Laporan: **ketepatan kirim** per sopir & pelanggan, **utilisasi armada** (trip, km, muatan rata-rata, biaya), **biaya per trip** dengan selisih setoran.
- Data dummy `uv run seed-distribution`: ± 2 minggu trip (ganti batch, kurang, sebagian/ditolak, COD, tagihan, transfer, jemput retur, biaya disetujui/ditolak, setoran kurang); 3 trip dibiarkan terbuka untuk demo.

### Diubah
- **Surat jalan harus di-pick ke STAGING sebelum berangkat** (juga tanpa trip). Surat jalan yang dibawa trip berangkat & dikonfirmasi lewat trip.
- Akun dengan peran Sopir saja langsung masuk ke `/driver`.
- `seed-sales` menyertakan langkah pick.

## [0.6.0] — 2026-11-11 — M5 Sales Grosir + Piutang

### Ditambahkan
- Menu **Penjualan**: Sales order, Surat jalan, Faktur, Retur penjualan, Piutang & penagihan, Setoran salesman, Promo, Laporan penjualan; strip Penjualan di dashboard.
- **Sales order** (bisa di HP untuk salesman): harga otomatis dari daftar harga pelanggan (harga terbaik per qty minimum), **promo** otomatis (beli N gratis M, diskon %), diskon manual berbatas peran; cek **kredit** (limit, tunggakan) → satu approval Manajer Penjualan dengan semua alasannya.
- **Reservasi stok FEFO** saat SO terkonfirmasi; stok yang dipesan tidak bisa dipakai dokumen lain.
- **Surat jalan** + cetak: berangkat = stok keluar dari batch yang dipesan; konfirmasi terima sebagian/ditolak → barang ditolak kembali ke gudang, **faktur otomatis** + cetak.
- **Piutang**: daftar jatuh tempo, umur piutang; **pelunasan** transfer/tunai/**giro** (Giro Diterima → cairkan ke bank), alokasi faktur tertua dulu; **tagihan lapangan** oleh salesman (Kas Salesman) dan **setoran** dengan selisih berjejak.
- **Retur penjualan** dari faktur → approval → gudang memeriksa (baik/rusak ke karantina) → nota kredit / saldo kredit pelanggan.
- Jurnal otomatis penjualan (HPP, piutang, penjualan, PPN keluaran, retur) + butir checklist **Piutang = sub-ledger**.
- Salesman per pelanggan (form & Data Hub), pengaturan batas diskon. Peran Admin Sales & Salesman, user demo `manajer.sales`, `admin.sales`, `salesman.1`, `salesman.2`. Data dummy `uv run seed-sales`.

## [0.5.0] — 2026-11-10 — M4 Accounting

### Ditambahkan
- Menu **Keuangan**: Utang & jatuh tempo, Pembayaran supplier, Kas & bank, Jurnal, Laporan keuangan, Periode & tutup buku, Daftar akun; strip Keuangan di dashboard.
- **Jurnal otomatis** dari penerimaan barang, tagihan supplier (GRNI, PPN masukan, selisih harga beli), retur (nota debit bila sudah ditagih), stok awal, penyesuaian & transfer stok (per cabang). Satu kejadian = satu jurnal.
- **Pemutar ulang**: `pnpm --filter @vantor/api accounting:replay` membangun buku besar dari semua kejadian lama dengan tanggal aslinya.
- **Pembayaran supplier**: satu pembayaran untuk banyak tagihan (penuh/sebagian), biaya transfer & potongan, approval Manajer Keuangan; daftar jatuh tempo & umur utang.
- **Kas & bank**: rekening per cabang, kas keluar/masuk/transfer (approval ≥ Rp 5 jt), buku kas dengan saldo berjalan.
- **Jurnal manual** dengan approval & jurnal pembalik.
- **Periode**: checklist tutup buku (antrean event, Persediaan = buku stok, Utang = sub-ledger), tutup & buka ulang dengan alasan; kejadian terlambat dialihkan ke periode terbuka berikutnya.
- **Laporan**: laba rugi & neraca (per cabang / perbandingan), neraca saldo, buku besar, arus kas; ekspor CSV.
- Seed: bagan akun SAK EP, pemetaan akun, 6 rekening kas/bank, peran Akuntan & Staf Keuangan, user demo `akuntan` & `staf.keuangan`, aturan approval PAY/CB. Data dummy `uv run seed-accounting`.

## [0.4.0] — 2026-11-10 — M3 Purchasing

### Ditambahkan
- Menu **Pembelian**: Permintaan (PR), Purchase order, Penerimaan barang, Retur pembelian, Tagihan supplier, PO outstanding; ringkasan pembelian di dashboard.
- **PR opsional**: Kepala Gudang meminta dari daftar "perlu dipesan" → Purchasing menggabungkan banyak PR menjadi PO per supplier (harga beli terakhir terisi otomatis); PO langsung juga bisa.
- **PO**: diskon bertingkat sampai 3 (10 + 5 + 2), barang bonus, PPN termasuk/belum termasuk, approval Manajer Operasional (+ Direktur ≥ Rp 50 jt), cetak PO, tutup sisa dengan alasan, batalkan.
- **Penerimaan barang di HP**: sebagian/penuh, toleransi lebih-kirim per supplier (default 0%), batch & ED, barang rusak ditolak atau masuk **rak karantina**; bonus masuk stok dengan harga 0 (menurunkan rata-rata).
- **Retur pembelian** dari GR (stok keluar tepat dari batch & rak asal).
- **Tagihan supplier** dengan **3-way match** per baris (selisih harga > 1% atau qty → approval Manajer Keuangan), satu tagihan untuk banyak GR, No. faktur pajak & PPN masukan terpisah, jatuh tempo dari termin supplier.
- Data Hub supplier: kolom `toleransi_lebih_kirim`. Data dummy `uv run seed-purchasing`: 18 PO di semua status, GR, dan tagihan (3 menunggu approval).
- Seed: izin pembelian per peran, approval PI, user demo `staf.purchasing` & `manajer.keuangan`.

### Ditambahkan
- **Vantor Design System v1**: token warna (latar abu hangat, panel putih, aksi hitam, aksen kuning-limau, warna status lembut), tipografi Geist/Geist Mono, radius & spasi; komponen tombol, badge, pencarian, tabel, tab pil, kartu KPI, panel, avatar, keadaan kosong. Mockup: kanvas "Vantor Design System".
- **Sidebar baru** (menu aktif hitam, modul "segera hadir", kartu antrean approval, kartu pengguna) dan menu pil di HP.
- **Revisi desain 1:** dropdown baru (berkelompok, bisa dicari, lebar konsisten: pil di bar filter, penuh di formulir) menggantikan semua `<select>`; pemilih tanggal & rentang tanggal dengan preset; **sidebar bertingkat** (sub-menu Inventory & Administrasi, cari menu Ctrl K, mode ringkas dengan flyout, laci di HP); tema selalu terang.
- **Dashboard per peran** (`/dashboard`, halaman awal setelah login): tampilan gudang (KPI, alur transfer, transfer terbuka, ED dekat, perlu dipesan, rak terkunci, nilai per gudang), tampilan toko (barang sedang datang → terima), antrean approval. API `GET /inventory/summary`.

## [0.3.0] — 2026-11-10 — M2 Inventory

### Ditambahkan
- Menu **Inventory**: Stok (per produk atau per rak & batch, nilai bagi yang berizin), **Kartu stok** dengan saldo berjalan, Transfer, Stock opname, Penyesuaian, Pengecualian & kedaluwarsa, Titik pesan ulang.
- **Buku stok** (pergerakan tidak pernah diubah) + saldo per produk × rak × batch + **harga pokok rata-rata bergerak**.
- Aturan gudang: **gudang pusat tidak boleh minus**, batch wajib untuk produk "lacak batch", keluar **FEFO** (batch lewat ED dilewati). **Toko boleh minus sementara** (muncul di Pengecualian), tanpa batch.
- **Transfer**: toko meminta atau gudang pusat mengirim langsung → setujui (ubah qty) → kirim (stok ke "dalam perjalanan") → terima di HP (sebagian → selisih jadi penyesuaian).
- **Stock opname** per rak: rak dikunci, hitung dengan scan barcode di HP, selisih diajukan sebagai penyesuaian; ditolak → hitung ulang.
- **Penyesuaian** (rusak, hilang, kedaluwarsa, selisih) lewat approval ADJ: Kepala Gudang, + Manajer Operasional bila ≥ Rp 1 juta; stok berubah otomatis setelah disetujui.
- **Titik pesan ulang** min/max per produk per gudang dan daftar "perlu dipesan".
- Data Hub: impor **Stok awal** dan **Titik pesan ulang**. Data dummy `uv run seed-stock`: 3.446 baris stok awal & 1.569 min/max.
- Seed: izin inventory per peran, format nomor CNT, user demo `kepala.toko` (Toko Bekasi); `kepala.gudang` kini juga mengawasi toko.

### Diperbaiki
- Badge jumlah di kotak masuk Approval menyebabkan hydration mismatch.
- E2E dijalankan berurutan (satu worker) agar stabil terhadap dev server.

## [0.2.0] — 2026-11-09 — M1b Master Data & Data Hub

### Ditambahkan
- **Kategori & merek**, **satuan bertingkat** (mis. PCS → PAK → DUS) dan **barcode per satuan** untuk setiap produk.
- **Mitra**: pelanggan dan/atau supplier dengan profil (kelas, daftar harga, limit kredit, termin, lead time) dan **banyak alamat** (satu utama).
- **Daftar harga** Retail, Grosir 1, Grosir 2 dengan **tanggal berlaku**, harga khusus cabang, dan harga bertingkat per jumlah; jadwalkan & batalkan harga; riwayat harga per produk.
- **Data Hub**: template Excel, impor .xlsx/.csv dengan pratinjau per baris dan simpan semua-atau-tidak, ekspor Excel/CSV, riwayat impor.
- **Data dummy** (Python `uv run seed-master`): 800 produk, 12 supplier, 300 pelanggan, 372 alamat, 4.434 harga — dimasukkan lewat Data Hub.

### Diubah
- Harga retail tidak lagi disimpan di produk; dipindahkan otomatis ke daftar harga Retail (migrasi data).

## [0.1.0] — 2026-11-09 — M1a Fondasi Administrasi

### Ditambahkan
- Area **Administrasi** (`/admin`) dengan menu yang mengikuti izin: Ringkasan sistem, Organisasi (cabang, gudang, lokasi rak), Pengguna, Peran & izin (matriks izin), Pengaturan (profil perusahaan, pajak), Penomoran dokumen, Aturan approval (+ uji aturan), Analitik sistem (event gagal + ulangi, sesi aktif + cabut), Audit log.
- **Mesin approval** bertingkat per jenis dokumen, nilai minimum, dan cabang; kotak masuk **Approval** yang ramah HP dengan badge jumlah menunggu.
- **Penomoran dokumen tanpa celah** per jenis, cabang, dan periode.
- Halaman **Akun saya** untuk ganti password (sesi lain otomatis keluar).
- Seed: 9 peran, gudang & rak, 14 format nomor, aturan approval contoh, user demo penyetuju (opsional).

### Diperbaiki
- Kolom opsional yang dikosongkan (alamat, telepon, deskripsi) tidak lagi ditolak saat disimpan.

## [0.0.2] — 2026-11-09

### Diubah
- Nama project menjadi **Vantor ERP** (ADR-008): paket `@vantor/*`, paket Python `vantor_data`, database `vantor`/`vantor_test`, teks UI dan dokumen.

## [0.0.1] — 2026-11-09 — M0 Walking Skeleton

### Ditambahkan
- Monorepo pnpm + Turborepo; paket `domain-kit` (Money, Quantity, Result, UUID v7) dan `contracts` (Zod).
- API NestJS 12: login berbasis session, CSRF, hak akses per permission, error Problem Details, audit log, transactional outbox + worker, modul Produk (daftar, detail, tambah, ubah dengan optimistic locking).
- Web Next.js 16: halaman login, app shell, daftar produk (cari, filter status, paging), form tambah/ubah produk.
- Skema database `core` (migrasi `init_core`) dan seed referensi: PT Sumber Makmur Distribusi, 5 cabang, 5 peran, admin.
- Proyek Python `services/data` dengan pemeriksaan koneksi read-only.
- Aturan batas modul (dependency-cruiser), Vitest, Playwright, GitHub Actions CI.

### Riwayat dokumen (sebelum 0.0.1)

### Ditambahkan
- Dokumen fondasi 01–11 (visi, studi kasus, katalog modul, alur bisnis, arsitektur, model data, standar, keamanan, testing, platform data, AI Office 3D).
- Dokumen hidup: ROADMAP, jurnal kerja, risk register, parking lot, glosarium.
- Template spek modul & kasus lapangan, serta brief 7 modul inti.
- ADR-001 s/d ADR-007.
