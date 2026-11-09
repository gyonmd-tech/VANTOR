# Changelog

Semua perubahan penting dicatat di sini. Format mengikuti [Keep a Changelog](https://keepachangelog.com/id-ID/1.1.0/), dan versi mengikuti milestone (`v0.<M>.x`).

## [Unreleased]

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
