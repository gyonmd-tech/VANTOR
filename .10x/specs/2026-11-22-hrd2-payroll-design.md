# Spec: M11 HRD-2 — Penggajian (gaji, BPJS, PPh 21, THR & bonus, kasbon & pinjaman)

**Tanggal:** 2026-11-22 · **Status:** Desain disetujui pemilik (2026-11-22) · **Feature slug:** `m11-payroll` · **Rilis:** v0.12.0 → v0.12.1 (penyempurnaan) → v0.12.2 → v0.12.3 (nomor digeser 2026-11-28)
**Dasar:** spec M10 (HRD-2 = upah lembur, penggajian, klaim & pinjaman); ADR-038 (modul HR), ADR-040 (data sensitif), ADR-017/018 (posting & periode Accounting), mesin approval M1a; arah produk "modul kerja lintas industri".
**Keputusan brainstorm (2026-11-22):**

| # | Pertanyaan | Keputusan |
|---|---|---|
| Q1 | Frekuensi | **B** — bulanan untuk tetap/kontrak/magang; **mingguan** untuk harian/lepas (dari absen minggu itu) |
| Q2 | PPh 21 | **C** — gross atau gross-up dipilih per golongan/karyawan (bawaan gross); TER bulanan/harian, hitung setahun di Desember/bulan keluar |
| Q3 | Pembayaran | **C** — file transfer massal per bank + tunai dari kas + status per orang (dibayar/tertunda/gagal, kirim ulang) + pembayaran dipecah (sebagian/dua tahap) |
| Q4 | THR & bonus | **C** — THR otomatis (Permenaker 6/2016) sebagai siklus khusus + siklus bonus berbasis aturan + bonus manual |
| Q5 | Kasbon & pinjaman | **C** — pengajuan dari HP, cicilan otomatis dengan batas, pelunasan dipercepat, potong saat keluar, tunda cicilan dengan persetujuan |
| Q6 | Persetujuan | **C** — mesin approval M1a (tahap & ambang per perusahaan, pemisahan tugas, dari HP, kotak Approval umum → menutup TD-60) |
| Q7 | Rilis | **B** — tiga rilis bertahap (lihat bawah) |

Acuan tampilan: mockup "Penggajian Oktober 2026", "Slip gaji (HP)", dan "Struktur gaji" (2026-11-22), mengikuti design system HRD v0.11.1.

## Rilis
| Rilis | Isi | Bisa dipakai untuk |
|---|---|---|
| **v0.12.0 — Inti penggajian** | P1–P8, P12 sebagian (jurnal, slip) | Menggaji bulanan & mingguan sampai slip di HP |
| **v0.12.2 — Kasbon, pinjaman, THR, bonus** | P9–P11 | Siklus THR, bonus, kasbon/pinjaman dengan cicilan |
| **v0.12.3 — Laporan & pajak tahunan** | P13, hitung Desember/keluar diuji tuntas | Laporan biaya TK, BPJS, PPh 21 masa, 1721-A1 |

## Scope
| # | Fitur |
|---|---|
| P1 | **Modul Penggajian** (`payroll`, butuh `hrd`): ruang kerja HRD mendapat menu **Penggajian**; izin `payroll.view/prepare/approve/pay/settings`; peran bawaan Manajer HRD (siapkan), Manajer Keuangan (setujui, bayar) |
| P2 | **Struktur gaji**: golongan (mis. Harian, Staf, Supervisor, Manajer) dengan komponen: **tetap** (pokok, tunjangan tetap), **per hadir** (uang makan/transport), **lembur** (PP 35/2021), **potongan** (alpa, telat, izin tanpa upah), **otomatis** (BPJS, PPh 21); setiap komponen: dasar hitung, ikut BPJS/PPh atau tidak, berlaku sejak tanggal |
| P3 | **Profil gaji per karyawan**: golongan, frekuensi (bulanan/mingguan — mengikuti jenis kepegawaian, bisa diubah), nilai yang berbeda dari golongan, status PTKP (dari data keluarga), metode PPh 21 (gross/gross-up), kepesertaan BPJS, rekening atau **tunai**; riwayat perubahan bertanggal (kenaikan gaji berlaku sejak) |
| P4 | **Mesin hitung** (`@vantor/payroll-core`, aturan murni): prorata masuk/keluar tengah periode; lembur 1/173 × upah, jam ke-1 1,5×, berikutnya 2× (hari libur sesuai tabel PP 35/2021); BPJS Kesehatan (4% perusahaan, 1% karyawan, batas upah) dan Ketenagakerjaan (JHT 3,7/2, JKK sesuai tingkat risiko, JKM 0,3, JP 2/1 dengan batas upah); PPh 21 **TER bulanan** (kategori A/B/C) dan **TER harian**, **gross-up** dengan iterasi sampai seimbang, hitung setahun di Desember/bulan keluar; pembulatan sesuai aturan; **tabel tarif bertanggal berlaku** (bisa diperbarui tanpa rilis kode) |
| P5 | **Siklus penggajian** (bulanan/mingguan): 6 langkah — **Periode dikunci** (bulanan butuh rekap M10 terkunci; mingguan memakai absen minggu itu) → **Hitung draf** → **Cek selisih** (naik/turun > ambang, rekening kosong, gaji bersih negatif/di bawah batas, karyawan baru/keluar) → **Disetujui** → **Dibayar** → **Slip terkirim**; hitung ulang selama draf; satu siklus per frekuensi per periode |
| P6 | **Penyesuaian satu kali** di siklus: bonus/insentif manual, potongan lain, **koreksi periode lalu** (koreksi absen yang masuk setelah periode dikunci) — semuanya beralasan dan teraudit |
| P7 | **Persetujuan** lewat mesin approval M1a: tahap & ambang total per perusahaan (bawaan: Manajer HRD → Manajer Keuangan; > ambang + Direktur); penyusun draf tidak bisa menyetujui sendiri; dari HP & kotak Approval umum (pengajuan HR lain ikut masuk — **TD-60**) |
| P8 | **Pembayaran**: file transfer massal per bank (BCA, Mandiri, BRI, BNI, CSV umum) dikelompokkan per rekening sumber; **tunai** dari kas (tanda terima); status per orang **dibayar / tertunda / gagal**, kirim ulang yang gagal (mis. rekening ditolak), **pembayaran dipecah** (sebagian karyawan dulu, atau dua tahap per tanggal); setiap pembayaran → bukti kas keluar (ACC) |
| P9 | **Kasbon & pinjaman** (v0.12.2): pengajuan dari HP (Ajukan › Kasbon/Pinjaman) → atasan → HR → Keuangan; batas (kasbon ≤ % gaji pokok, pinjaman tenor maks), cicilan dipotong otomatis di setiap siklus dengan **batas potongan** agar gaji bersih tidak di bawah ambang; pelunasan dipercepat (HP/tunai); **tunda cicilan** dengan persetujuan; sisa dipotong saat keluar, kelebihan jadi piutang; sisa pinjaman terlihat di HP |
| P10 | **THR** (v0.12.2): siklus khusus dengan tanggal bayar (bawaan H-7 hari raya per agama karyawan); ≥ 12 bulan = 1 bulan upah, < 12 bulan prorata, harian = rata-rata upah 12 bulan (atau sejak masuk); PPh 21 TER; alur bayar sama dengan P8 |
| P11 | **Siklus bonus berbasis aturan** (v0.12.2): aturan yang disusun HR — × bulan gaji (tahunan), bonus kehadiran (tanpa alpa/telat dalam periode), insentif target (nilai diimpor/diisi per orang) — dengan **pratinjau** siapa dapat berapa sebelum dibuat siklus; tetap bisa bonus manual (P6) |
| P12 | **Integrasi**: jurnal otomatis lewat facade Accounting (Beban gaji per departemen/cabang ↔ Utang gaji, Utang BPJS, Utang PPh 21, Piutang karyawan); slip gaji di **Absensi › Slip gaji** (PIN, unduh PDF); Asisten AI (`biaya_gaji_periode`, `slip_saya`, `sisa_pinjaman_saya` — tanpa nama di `data`, AI-R03); Kantor 3D (staf HRD/Keuangan bereaksi saat gaji dibayar; tanpa nominal); outbox `payroll.RunApproved`, `payroll.RunPaid`, `payroll.LoanDisbursed` |
| P13 | **Laporan** (v0.12.3): rekap gaji per departemen/cabang/golongan, perbandingan antarperiode, iuran BPJS per program, PPh 21 masa (data untuk e-Bupot), bukti potong **1721-A1** akhir tahun/karyawan keluar, ekspor Excel |

## Aturan
- PY-R01: nominal gaji, profil gaji, slip, dan pinjaman adalah **data sensitif** (ADR-040): utuh untuk Manajer HRD & Manajer Keuangan; Staf HRD tersamar; karyawan hanya miliknya; setiap pembukaan utuh tercatat di log akses.
- PY-R02: siklus bulanan hanya bisa dihitung dari periode kehadiran yang **sudah dikunci**; setelah siklus disetujui, angkanya beku — perubahan lewat koreksi di siklus berikutnya.
- PY-R03: penyusun draf ≠ penyetuju (pemisahan tugas); setiap penolakan wajib beralasan dan mengembalikan siklus ke draf.
- PY-R04: tabel tarif (BPJS, TER, PTKP, batas upah) **bertanggal berlaku** dan teraudit; siklus memakai tabel yang berlaku di akhir periode.
- PY-R05: potongan (kasbon, alpa, lain-lain) tidak boleh membuat gaji bersih di bawah ambang perusahaan; sisanya ditunda ke siklus berikutnya.
- PY-R06: setiap pembayaran (transfer/tunai/sebagian) tercatat per orang dan menghasilkan bukti kas; status gagal tidak mengubah jurnal sampai dikirim ulang atau dibatalkan.
- PY-R07: jurnal gaji lewat facade Accounting dan menghormati periode buku (ACC-R04); periode tertutup → ditolak.
- PY-R08: file bank tidak disimpan permanen (dibuat ulang saat diunduh), hanya hash & ringkasannya.

## Model data (ringkas, skema `payroll`)
`grades`, `components`, `grade_components` · `profiles` (bertanggal, terenkripsi untuk nominal) · `tax_tables` (jenis, berlaku sejak, isi JSON) · `runs` (jenis: BULANAN/MINGGUAN/THR/BONUS, periode, status, total) · `run_lines` (per karyawan: pendapatan, potongan, BPJS, PPh, bersih, rincian JSON, tanda cek) · `adjustments` · `payments` & `payment_items` (per orang, status) · `loans` & `loan_installments` (v0.12.2) · `bonus_rules` (v0.12.2).

## Di luar scope
Klaim reimbursement (HRD-3), integrasi langsung API bank/host-to-host, e-filing langsung ke DJP/BPJS, pesangon & PHK (HRD-3 hubungan industrial), multi-mata uang, payroll lintas negara.

## Pengujian
- **Unit** `payroll-core`: kasus nyata per komponen — prorata, lembur hari kerja/libur, batas upah BPJS, TER A/B/C dan harian, gross-up konvergen, hitung Desember & bulan keluar (target ≥ 60 kasus; angka acuan dihitung manual).
- **Integration**: siklus bulanan & mingguan dari data M10 terkunci, approval 2–3 tahap, jurnal seimbang (selisih Rp 0), pembayaran dipecah & gagal-kirim ulang, data sensitif tersamar per peran.
- **E2E**: HR menyusun siklus → cek selisih → Keuangan menyetujui dari HP → file bank → tandai dibayar → karyawan membuka slip dengan PIN; axe untuk halaman baru.

## Pertanyaan terbuka untuk desain detail
- Angka acuan tarif (batas upah BPJS, JKK per tingkat risiko, tabel TER) diisi dari peraturan yang berlaku dan diverifikasi ulang sebelum v0.12.0.
- Format file tiap bank (kolom, encoding) diverifikasi dengan contoh file resmi saat C4.
