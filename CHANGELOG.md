# Changelog

Semua perubahan penting dicatat di sini. Format mengikuti [Keep a Changelog](https://keepachangelog.com/id-ID/1.1.0/), dan versi mengikuti milestone (`v0.<M>.x`).

## [Unreleased]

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
