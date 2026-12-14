# M11 HRD-2 penutup — Laporan & pajak tahunan (v0.12.4)

**Tanggal:** 2026-12-13 · **Status:** Disetujui pemilik (2026-12-13) · **Induk:** `2026-11-22-hrd2-payroll-design.md` (P13), `2026-11-28-m11-kasbon-thr-bonus.md`, ADR-040/041
**Tujuan:** penggajian bisa dipakai sungguhan sampai akhir tahun pajak. Rilis ini menghasilkan laporan biaya tenaga kerja, berkas PPh 21 untuk Coretax DJP dan bukti potong 1721-A1 untuk karyawan, serta memastikan hitungan pajak setahun di Desember (dan di bulan keluar) lengkap. Rilis ini menutup HRD-2.

## Keputusan brainstorm (2026-12-13)

| # | Pertanyaan | Pilihan |
|---|---|---|
| Q9 | Berkas pajak | **C** rekap di layar + unduhan Excel dengan kolom sesuai templat impor Coretax (BPMP bulanan, BPA1 tahunan). HR mengubahnya ke XML dengan konverter DJP. Pemetaan kolom disimpan sebagai data, jadi perubahan format DJP cukup diatasi dengan mengubah pemetaan. |
| Q10 | 1721-A1 ke karyawan | **C** terbit otomatis saat siklus Desember atau siklus bulan keluar dibayar. Tampil di Slip gaji HP (PIN slip yang sama), bisa diunduh PDF, karyawan dapat notifikasi. HR bisa mengunduh semua sekaligus (ZIP). |
| Q11 | Cakupan laporan | **C** laporan inti + perbandingan antarperiode dengan sorotan selisih + tren 12 bulan + kartu di dasbor HRD/Analitik + alat Asisten AI. |
| Q12 | Hitungan Desember | **C** penjaga otomatis: siklus Desember ditandai "perlu dihitung ulang" bila sesudahnya ada THR/bonus tahun itu yang disetujui, dan tidak bisa diajukan sebelum dihitung ulang. Ditambah catatan penghasilan dari pemberi kerja sebelumnya. Kelebihan potong dikembalikan di slip. |
| Q13 | Kelengkapan data | **C** cek kelengkapan sebelum unduh/terbit; unduhan diblokir sampai lengkap. Ditambah tab identitas pemotong: NPWP/NITKU per cabang, penandatangan, nomor bukti potong berurutan per tahun. |

## Fitur

### R1 Identitas pemotong
Tab baru di **Struktur & tarif › Pemotong pajak**:
- NPWP perusahaan (16 digit).
- NITKU per cabang (22 digit; bawaan = NPWP + `000000` untuk pusat).
- Penandatangan bukti potong: nama, NIK/NPWP (disegel seperti data sensitif ADR-040), jabatan.
- Awalan dan nomor urut 1721-A1 per tahun (bawaan `1.1-12.YY-0000001`; bisa diubah, tidak boleh mundur).

Hanya Manajer HRD dan Manajer Keuangan yang bisa mengubah; perubahan dicatat di jejak audit.

### R2 Cek kelengkapan
Satu daftar "Data pajak belum lengkap" per tahun/bulan. Yang diperiksa:
- NIK 16 digit.
- Status PTKP.
- Kategori TER sesuai PTKP.
- NITKU cabang.
- Penandatangan.
- Tanggal masuk/keluar (untuk masa kerja 1721-A1).

Setiap baris punya tautan ke profil gaji atau panel karyawan. Unduhan Coretax dan penerbitan 1721-A1 diblokir dengan alasan sampai daftar kosong. Rekap di layar tetap bisa dilihat.

### R3 PPh 21 masa (BPMP)
**Penggajian › Laporan › PPh 21 masa**, per bulan:
- Isi per karyawan: penghasilan bruto (gaji + THR/bonus bulan itu), DPP, tarif TER, PPh dipotong, metode (gross/gross-up). Total per cabang/NITKU.
- Sumber data: siklus BULANAN, MINGGUAN, THR dan BONUS yang sudah **disetujui** pada bulan pembayaran.
- Unduh Excel templat BPMP Coretax (satu baris per karyawan per bulan) dan Excel rekap umum.
- Bulan Desember dan bulan keluar memakai PPh hasil hitungan setahun. Nilai negatif (lebih potong) ditampilkan apa adanya.

### R4 1721-A1 (BPA1)
- Terbit saat siklus Desember **dibayar**, atau saat siklus bulan keluar karyawan dibayar.
- Isi mengikuti formulir 1721-A1, angka 1–22:
  - gaji, tunjangan PPh (gross-up), tunjangan lain, lembur, honorarium, premi asuransi dibayar pemberi kerja, natura, THR/bonus;
  - bruto, biaya jabatan, iuran pensiun/JHT;
  - neto, neto pemberi kerja sebelumnya, PTKP, PKP;
  - PPh setahun, PPh dari pemberi kerja sebelumnya, PPh terutang, PPh sudah dipotong, lebih/kurang.
- Masa perolehan dari bulan masuk sampai Desember atau bulan keluar.
- Nomor urut dari R1. Dokumen beku setelah terbit (`payroll.tax_slips`).
- Pembetulan: siklus koreksi menerbitkan 1721-A1 **pembetulan** (nomor sama, ditandai "Pembetulan ke-n"); dokumen lama tetap tersimpan.
- HR:
  - daftar per tahun (status terbit/pembetulan/belum);
  - unduh Excel templat BPA1 Coretax, PDF per orang, dan ZIP semua;
  - karyawan keluar muncul di bulan keluarnya.
- Karyawan:
  - **Slip gaji › Bukti potong 1721-A1** di HP, dibuka dengan PIN slip yang sama;
  - unduh PDF;
  - notifikasi "Bukti potong 1721-A1 tahun YYYY sudah terbit".

### R5 Hitungan setahun lengkap (TD-82)
- Hitungan setahun Desember/bulan keluar menjumlahkan **semua** siklus tahun itu yang sudah disetujui: BULANAN, MINGGUAN, THR dan BONUS. Ditambah penghasilan dan PPh dari pemberi kerja sebelumnya (R6).
- Penjaga: bila sesudah siklus Desember dihitung ada siklus THR/BONUS tahun yang sama yang disetujui, siklus Desember ditandai **Perlu dihitung ulang** dengan spanduk dan alasan.
  - Ajukan/setujui diblokir sampai dihitung ulang.
  - Kalau siklus Desember sudah disetujui, HR diarahkan ke siklus koreksi.
- Lebih potong (`due` negatif) dikembalikan sebagai baris "Pengembalian PPh 21" di slip Desember/bulan keluar. Sudah didukung mesin hitung; rilis ini menambahkan pengujian tuntas dan tampilan.
- Karyawan yang keluar lalu masuk lagi di tahun yang sama: masa sebelumnya dihitung sebagai "pemberi kerja sebelumnya" dari 1721-A1 Vantor sendiri (otomatis).

### R6 Pemberi kerja sebelumnya
Di **Profil gaji › Pajak**, per karyawan per tahun:
- nama dan NPWP pemberi kerja sebelumnya;
- masa (bulan dari–sampai);
- penghasilan neto;
- PPh 21 yang sudah dipotong;
- nomor 1721-A1 lama.

Data disegel (ADR-040) dan hanya terlihat oleh peran yang boleh melihat nominal (PY-R01). Hanya dipakai di hitungan setahun dan dicetak di 1721-A1 angka 13 dan 18.

### R7 Laporan biaya tenaga kerja
**Penggajian › Laporan**, dengan tab Ringkasan, Biaya gaji, BPJS, PPh 21 masa dan 1721-A1:
- **Biaya gaji**:
  - rekap per cabang / departemen / golongan;
  - kolom per komponen: gaji pokok, tunjangan, lembur, THR & bonus, BPJS bagian perusahaan, tunjangan PPh, total biaya, jumlah orang, rata-rata;
  - rentang bulan bebas;
  - unduh Excel.
- **BPJS**: iuran per program (JKK, JKM, JHT, JP, Kesehatan), bagian perusahaan & karyawan, per cabang, cocok dengan jurnal utang BPJS.
- **Perbandingan**: bulan ini vs bulan lalu atau vs bulan yang sama tahun lalu, per komponen dan per unit. Selisih ≥ ambang (bawaan 20% **dan** ≥ Rp1 jt) disorot dengan penyebab teratas (misalnya "lembur Gudang +45%, 6 orang").
- **Tren 12 bulan**: grafik total biaya, jumlah orang, biaya per orang.
- Angka nominal mengikuti PY-R01: Staf HRD melihat tersamar; agregat per unit dengan < 3 orang juga tersamar agar gaji perorangan tidak bisa ditebak.

### R8 Dasbor & Asisten AI
- Kartu **Biaya tenaga kerja** di dasbor HRD dan ruang kerja Analitik: bulan terakhir, perubahan vs bulan lalu, tautan ke Laporan. Data dari tabel ringkasan yang sama, tidak dihitung ulang.
- Alat AI:
  - `biaya_gaji`: total/per cabang/departemen untuk rentang bulan.
  - `pph21_masa`: total PPh 21 per bulan dan jumlah karyawan.
  - `status_1721a1`: berapa yang sudah terbit/belum, dan daftar data yang kurang (jumlah, tanpa nama di `data`).

  Semuanya mengikuti AI-R03 (agregat, tanpa nama dan nominal perorangan) dan izin `payroll.report`.

## Aturan

| Kode | Aturan |
|---|---|
| TX-R01 | Laporan dan berkas pajak hanya memakai siklus yang sudah disetujui; draf tidak pernah masuk. |
| TX-R02 | 1721-A1 yang sudah terbit tidak berubah; perubahan selalu lewat pembetulan dengan riwayat. |
| TX-R03 | Unduhan Coretax dan penerbitan 1721-A1 diblokir selama cek kelengkapan belum bersih. |
| TX-R04 | Siklus Desember/bulan keluar tidak bisa diajukan selama ada THR/BONUS tahun itu yang disetujui sesudah siklus dihitung. |
| TX-R05 | NIK, NPWP, data pemberi kerja sebelumnya dan isi 1721-A1 disegel di database; dibuka hanya untuk peran yang berhak, dan setiap unduhan per orang/ZIP dicatat di log akses. |
| TX-R06 | Agregat laporan dengan < 3 orang ditampilkan tersamar bagi peran yang tidak boleh melihat nominal perorangan. |

## Data (perkiraan)
- `payroll.tax_settings` (per perusahaan): NPWP, penandatangan (disegel), awalan & nomor urut per tahun.
- `NITKU` di cabang (kolom baru di tabel cabang lewat facade core, atau di `payroll.tax_branch`, mana yang menjaga batas modul).
- `payroll.prior_income` (karyawan × tahun, disegel).
- `payroll.tax_slips`: 1721-A1 per karyawan × tahun × pembetulan; isi disegel, nomor, tanggal terbit, siklus sumber.
- `payroll.runs.meta.stale` (atau kolom) untuk penanda "perlu dihitung ulang".
- Tabel ringkasan laporan per siklus × cabang × departemen × golongan (diisi saat siklus disetujui), supaya laporan dan dasbor tidak menghitung ulang dari baris gaji.

## Tahapan

| # | Isi |
|---|---|
| G1 | `payroll-core`: isi 1721-A1 dari ringkasan setahun (+ pemberi kerja sebelumnya, pembetulan), rekap BPMP, cek kelengkapan; ≥ 25 uji unit dengan angka acuan (setahun penuh, masuk tengah tahun, keluar, gross-up, lebih potong, THR/bonus Desember). |
| G2 | Migrasi + API: pengaturan pemotong, pemberi kerja sebelumnya, penanda Desember (TX-R04), hitungan setahun lengkap, tabel ringkasan; uji integrasi. |
| G3 | API laporan + unduhan Excel (rekap & templat Coretax BPMP/BPA1) + terbit 1721-A1 saat dibayar + PDF/ZIP + log akses; uji integrasi. |
| G4 | Web: Laporan (Ringkasan, Biaya gaji, BPJS, Perbandingan & tren, PPh 21 masa, 1721-A1), Struktur & tarif › Pemotong pajak, Profil gaji › Pajak, spanduk Desember. |
| G5 | HP: Slip gaji › 1721-A1 + notifikasi; kartu dasbor HRD/Analitik; alat Asisten AI. |
| G6 | E2E (alur Desember: THR disetujui → Desember perlu dihitung ulang → dibayar → 1721-A1 terbit → karyawan buka di HP), a11y halaman baru, CHANGELOG, status, keputusan. |

## Pengujian
- Unit `payroll-core`: angka acuan 1721-A1 dan hitungan setahun dari contoh resmi PMK 168/2023 dan contoh buatan untuk kasus khusus.
- Integrasi: TX-R01..R06, penanda Desember, pembetulan, penyamaran, log akses.
- E2E: alur Desember penuh dan unduhan Excel (nama kolom templat Coretax).

## Di luar cakupan
- File XML Coretax langsung dan pengiriman ke DJP (Q9: HR memakai konverter DJP).
- Bukti potong pegawai tidak tetap/bukan pegawai (BP21/BP26) dan SPT Masa PPh 21 induk.
- Laporan BPJS ke portal BPJS (format SIPP/e-Dabu): rekap di Vantor cukup untuk dicocokkan.

## Risiko
- **Kolom templat Coretax bisa berubah.** Mitigasi: pemetaan kolom sebagai data + catatan versi templat di halaman unduh. Kolom diverifikasi terhadap templat DJP terbaru saat G3. Pemilik perlu memastikan dengan satu impor uji di Coretax, karena saya tidak punya akses Coretax.
- **Tarif dan contoh PMK 168/2023.** Angka acuan uji diambil dari contoh resmi bila tersedia; kalau ada perbedaan tafsir, dicatat sebagai keputusan.

## Catatan implementasi (2026-12-14)
Bagian ini mencatat di mana hasil berbeda dari rencana di atas (lihat juga `.10x/decisions/sde/m11-payroll.md`, TD-84..88).

- **Tanpa tabel ringkasan:** laporan dihitung saat diminta dari baris gaji yang disegel (TD-84).
- **NITKU:** disimpan di `payroll.tax_branches`, tidak di tabel cabang, supaya batas modul terjaga.
- **Hak akses pengaturan pemotong:** hanya `payroll.settings` (Manajer HRD); Keuangan hanya melihat.
- **Penanda Desember:** hanya pengajuan yang diblokir; persetujuan tidak, dan HR bisa menarik lalu menghitung ulang.
- **Pemberi kerja sebelumnya:**
  - Diisi manual. Karyawan yang masuk kembali tidak diisi otomatis (TD-87).
  - Kelebihan potong dari kantor lama tidak dikembalikan (TD-86).
- **Isi 1721-A1:** mengikuti nomor isian 1–22; pemberi kerja sebelumnya di isian 14 (neto) dan 19 (PPh dipotong).
- **Penerbitan 1721-A1:** dinilai per orang (TD-85).
- **Filter cabang:** cek kelengkapan, PPh 21 masa, dan BPMP bisa difilter per cabang (`branchId`).
- **Kartu biaya tenaga kerja:** hanya di Dasbor HRD. Ruang Analitik yang ada sekarang berisi penjualan, keuangan, stok, toko, dan distribusi, tanpa halaman SDM.
- **Uji E2E:** memeriksa layar dan pemanggilan API. Alur Desember penuh (THR → penanda → bayar → terbit → buka dengan PIN) diuji di integrasi `m11-tax.int.ts`, karena E2E di data demo tidak bisa memajukan tahun pajak.
