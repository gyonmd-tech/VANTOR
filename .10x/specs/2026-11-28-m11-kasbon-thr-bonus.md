# M11 HRD-2 lanjutan — Kasbon & pinjaman (v0.12.2), THR & bonus (v0.12.3)

**Tanggal:** 2026-11-28 · **Status:** Disetujui pemilik (2026-11-28) · **Induk:** `2026-11-22-hrd2-payroll-design.md` (P9–P11), ADR-041
**Rilis:** v0.12.2 kasbon & pinjaman → v0.12.3 THR & bonus (termasuk insentif penjualan) → v0.12.4 laporan & pajak tahunan (dulu v0.12.3).

## Keputusan brainstorm (2026-11-28)

| # | Pertanyaan | Pilihan |
|---|---|---|
| Q1 | Aturan bawaan kasbon & pinjaman | **B** berjenjang masa kerja: kasbon ≤ 50% gaji pokok, maks 2× setahun, lunas sekali potong; pinjaman <1 th tidak boleh, 1–3 th ≤ 2× gaji pokok, >3 th ≤ 4×, tenor maks 12 bulan; tanpa bunga; satu pinjaman + satu kasbon aktif per orang. Semua angka bisa diubah HR. |
| Q2 | Pencairan | **C** Keuangan mencairkan (transfer/tunai dari rekening kas) + pencairan massal lewat file bank (format gaji) dengan status gagal/kirim ulang. |
| Q3 | THR | **C** per agama dari data karyawan (Idul Fitri, Natal, Nyepi, Waisak, Imlek); sistem mengusulkan siklus THR otomatis 30 hari sebelum hari raya dari kalender libur HRD; bawaan dibayar H-7. |
| Q4 | Bonus | **C** tiga jenis + pratinjau + insentif dari data penjualan: × bulan gaji (per golongan), bonus kehadiran penuh, insentif target (impor/isi manual) dan insentif penjualan otomatis (omzet salesman/kasir, tarif persen bertingkat). |
| Q5 | Cicilan tak tertagih | **C** tunda otomatis bila gaji bersih kurang; saat keluar dipotong dari gaji terakhir + THR/bonus belum dibayar, sisanya jadi piutang yang bisa dilunasi; pelunasan cepat dari HP; karyawan bisa mengajukan tunda 1–2 bulan (atasan → HR), batas per tahun. |
| Q6 | Pembagian rilis | **B** dua rilis: v0.12.2 kasbon & pinjaman; v0.12.3 THR & bonus; laporan geser ke v0.12.4. |

## v0.12.2 — Kasbon & pinjaman (P9)

### Fitur
- **L1 Pengaturan** (Penggajian › Struktur & tarif › tab Kasbon & pinjaman): plafon kasbon (% gaji pokok), kuota kasbon per tahun, tabel plafon pinjaman per masa kerja (× gaji pokok), tenor maks, jumlah aktif per orang, kuota tunda per tahun, batas tunda (bulan). Bawaan sesuai Q1.
- **L2 Pengajuan dari HP** (Absensi › Ajukan › Kasbon/Pinjaman): jenis, jumlah, tenor (pinjaman), alasan. Layar menghitung plafon & cicilan per bulan sebelum dikirim; di atas plafon ditolak dengan alasan.
- **L3 Persetujuan**: atasan → HR → Keuangan (pakai alur pengajuan HR M10 untuk atasan & HR; Keuangan lewat kotak Approval umum, jenis dokumen `LOAN`). Pemisahan tugas: pengaju ≠ penyetuju.
- **L4 Pencairan** (Penggajian › Kasbon & pinjaman): Keuangan memilih yang disetujui → tunai atau transfer dari rekening kas; transfer massal = tahap pencairan dengan file bank (BCA/Mandiri/BRI/BNI/CSV, generator yang sama dengan gaji); tandai cair/gagal, kirim ulang. Jurnal: Piutang karyawan ↔ Kas/bank per pencairan.
- **L5 Cicilan di siklus**: siklus bulanan mengambil cicilan jatuh tempo (pinjaman: per bulan mulai siklus pertama setelah tanggal cair; kasbon: penuh di siklus berikutnya) sebagai `installments` mesin hitung → batas gaji bersih (PY-R05), sisa ditunda otomatis ke siklus berikutnya dan ditandai `CICILAN_DITUNDA`. Saat siklus disetujui: cicilan yang terpotong dicatat ke kartu pinjaman. Pekerja harian: cicilan dipotong di siklus mingguan pertama tiap bulan.
- **L6 Tunda cicilan** (HP): ajukan tunda 1–2 bulan → atasan → HR; kuota per tahun; tenor bergeser.
- **L7 Pelunasan**: lunasi lebih cepat (tunai/transfer ke rekening perusahaan, dicatat Keuangan; jurnal Kas ↔ Piutang karyawan); dari HP karyawan bisa mengajukan pelunasan (Keuangan mengonfirmasi uang masuk).
- **L8 Karyawan keluar**: siklus bulan keluar memotong seluruh sisa (di atas batas gaji bersih karena hubungan kerja berakhir — dengan peringatan), kekurangannya tetap piutang karyawan terbuka dan muncul di daftar "piutang karyawan keluar". (Potong dari THR/bonus menyusul di v0.12.3.)
- **L9 Tampilan**: daftar pengajuan & pinjaman aktif (filter status), kartu pinjaman per orang (jadwal cicilan, riwayat potong, sisa), tab Kasbon di panel karyawan; HP: sisa pinjaman, jadwal, tombol tunda/lunasi. Nominal mengikuti PY-R01 (Staf HRD tersamar).
- **L10 Asisten AI**: `sisa_pinjaman_saya` — sisa & cicilan berikutnya milik penanya (sisa pinjaman tampil di HP tanpa PIN, jadi tidak membuka sesuatu yang lebih rahasia); `pinjaman_karyawan` untuk HR — jumlah & total agregat, tanpa nama di `data` (AI-R03).

### Aturan
- LN-R01 plafon & kuota dicek di server saat pengajuan dan saat persetujuan terakhir (gaji pokok dari profil gaji berlaku hari itu).
- LN-R02 nominal pinjaman disegel seperti nominal gaji (PY-R01); audit tanpa nominal.
- LN-R03 status: DIAJUKAN → DISETUJUI → CAIR (atau GAGAL_CAIR → kirim ulang) → BERJALAN → LUNAS; DITOLAK; DIBATALKAN (sebelum cair).
- LN-R04 cicilan hanya dicatat terpotong saat siklus **disetujui**; siklus ditolak/ditarik tidak mengubah kartu pinjaman.
- LN-R05 tidak ada bunga/biaya; jumlah cicilan = pokok ÷ tenor, dibulatkan ke rupiah, selisih di cicilan terakhir.

### Data (skema `payroll`)
`loan_settings` (JSON per perusahaan) · `loans` (employee, kind KASBON/PINJAMAN, amountEnc, tenor, status, approvedAt, disbursedAt, requestId) · `loan_installments` (loan, seq, dueMonth, amountEnc, status JADWAL/TERPOTONG/DITUNDA/LUNAS_CEPAT, runId) · `loan_disbursements` (tahap pencairan, method, cashAccount) + item per pinjaman · `loan_events` (tunda, pelunasan). Pengajuan & persetujuan atasan/HR memakai `hr.requests` kind baru `KASBON`/`PINJAMAN`/`TUNDA_CICILAN` lewat facade HR.

### Tes
Unit: plafon per masa kerja, jadwal cicilan & pembulatan, tunda, pelunasan. Integrasi: ajukan → setuju 3 tahap → cair (tunai & file bank, gagal & ulang) → siklus memotong & menunda → disetujui mencatat kartu → pelunasan → keluar. E2E: ajukan dari HP → setujui → cair → slip memperlihatkan cicilan; axe.

## v0.12.3 — THR & bonus (P10, P11) — dirinci 2026-12-09

Keputusan tambahan (2026-12-09): **Q7** PPh 21 THR/bonus di siklus terpisah = **selisih TER**: TER(gaji bulan itu + THR/bonus) − TER(gaji bulan itu); gaji bulan itu diambil dari siklus bulanan bulan tersebut (bila ada) atau diperkirakan dari profil gaji. **Q8** insentif penjualan dari **faktur terbit + struk kasir**: salesman = total faktur tanpa PPN dikurangi retur atas namanya di periode; kasir = total penjualan POS miliknya di periode.

### Fitur
- **T1 Agama karyawan**: kolom `agama` (Islam, Kristen, Katolik, Hindu, Buddha, Konghucu; opsional) di data karyawan HRD (form tambah/ubah, tabel). Hanya untuk THR; tidak dikirim ke Asisten AI.
- **T2 Pengaturan THR**: hari raya per agama (kata kunci di kalender libur HRD: Idul Fitri, Natal, Nyepi, Waisak, Imlek), bayar H-7 (bawaan), usulan muncul 30 hari sebelumnya.
- **T3 Usulan THR otomatis**: dasbor Penggajian menampilkan hari raya dalam 30 hari ke depan yang belum punya siklus THR, jumlah karyawan berhak, dan karyawan yang agamanya belum diisi.
- **T4 Siklus THR** (jenis `THR`): untuk karyawan aktif yang agamanya cocok dengan hari raya; masa kerja dihitung sampai tanggal bayar: < 1 bulan tidak dapat, 1–12 bulan prorata (masa kerja ÷ 12 × upah), ≥ 12 bulan 1× upah. Upah = gaji pokok + tunjangan tetap (profil). Pekerja harian: rata-rata upah bulanan 12 bulan terakhir dari siklus mingguan yang disetujui (kurang dari 12 bulan: rata-rata bulan yang ada; belum ada: upah harian × 25/21). Tanpa BPJS. Alur cek, persetujuan, pembayaran, slip sama dengan siklus gaji.
- **T5 Aturan bonus** (Struktur & tarif › Bonus): **× bulan gaji** per golongan (dengan masa kerja minimal); **kehadiran penuh** (nominal tetap bila tanpa alpa dan tanpa telat di periode); **insentif target** (nilai per orang diisi/ditempel dari Excel saat membuat siklus); **insentif penjualan** (kelompok salesman atau kasir, tarif persen bertingkat marginal per lapis omzet).
- **T6 Pratinjau & siklus bonus**: pilih aturan, periode, tanggal bayar (dan nilai target) → pratinjau siapa dapat berapa beserta dasarnya → buat **siklus BONUS** terpisah, atau masukkan sebagai penyesuaian kena pajak ke **siklus bulanan yang masih draf**.
- **T7 Pajak & jurnal**: PPh 21 selisih TER (Q7), gross-up mengikuti metode profil; hitungan setahun Desember ikut memperhitungkan THR/bonus yang sudah dibayar; jurnal beban THR & bonus (akun baru 6-1140) ↔ utang gaji/PPh 21.
- **T8 Karyawan keluar** (TD-80): sisa cicilan pinjaman karyawan yang keluar di bulan bayar ikut dipotong dari THR/bonus tanpa batas gaji bersih.
- **T9 HP & AI**: slip THR/bonus tampil di Absensi › Gaji dengan PIN yang sama; `biaya_gaji_periode` tetap untuk bulanan, alat baru `thr_bonus_ringkas` (agregat tanpa nama).

### Aturan
- TB-R01 siklus THR satu per hari raya; siklus bonus boleh banyak (nomor unik).
- TB-R02 karyawan tanpa agama tidak masuk siklus THR dan ditandai di usulan.
- TB-R03 nilai target per orang disegel seperti nominal gaji (PY-R01).
- TB-R04 insentif penjualan hanya untuk karyawan yang akunnya tersambung ke data karyawan (salesman/kasir = pengguna).

### Rencana implementasi v0.12.3
- **E1** payroll-core: `thrAmount`, `bonusFor` (4 jenis), `irregularTax` (selisih TER, gross-up) + unit.
- **E2** skema: `hr.employees.religion`, `payroll.runs.meta`, `payroll.bonus_rules`, unik siklus per jenis berkala; pengaturan THR; facade penjualan/POS per pengguna.
- **E3** siklus THR: usulan, pembuatan, hitung, pajak, jurnal, potong pinjaman keluar.
- **E4** aturan bonus, pratinjau, siklus BONUS / penyesuaian bulanan.
- **E5** tampilan HRD (dasbor, siklus, aturan bonus, agama), HP, AI.
- **E6** tes integrasi & E2E, regresi, CHANGELOG, rilis v0.12.3.

## Rencana implementasi v0.12.2
- **D1** kontrak & logika murni pinjaman (plafon, jadwal, tunda) di `@vantor/payroll-core` + unit.
- **D2** skema & migrasi, pengaturan, pengajuan dari HP lewat HR requests, persetujuan atasan/HR/Keuangan.
- **D3** pencairan tunai & file bank, jurnal piutang karyawan, gagal/ulang.
- **D4** cicilan di siklus (potong, tunda otomatis, catat saat disetujui), tunda atas pengajuan, pelunasan, karyawan keluar.
- **D5** tampilan HRD › Penggajian › Kasbon & pinjaman, panel karyawan, HP (Ajukan & Gaji), Asisten AI.
- **D6** tes integrasi & E2E, regresi, CHANGELOG, rilis v0.12.2.
