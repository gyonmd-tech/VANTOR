# ADR-030: Jam simulasi di API dan simulator bisnis lewat API

**Status:** Accepted (2026-11-14) · **Feature:** m8-data-platform · **Author:** 10x-Team (Architect + Staff Engineer + Security) · **Rincian dari:** ADR-007

## Context
M8 butuh riwayat 12 bulan volume penuh (Q2 A) yang lolos semua aturan bisnis. Semua seed sekarang menulis transaksi "hari ini"; logika tanggal bisnis tersebar di ± 59 file modul (`new Date()`, `jakartaToday()`). Struk kasir sudah bisa bertanggal lampau lewat sinkron offline (ADR-028).

## Decision
1. **Satu sumber waktu** `platform/clock`: `Clock.now()` dan `Clock.today()` (tanggal Jakarta). Semua tanggal bisnis di modul memakainya; `created_at`/`updated_at` database tetap waktu nyata.
2. **Tanggal simulasi per request**: middleware membaca `x-sim-date` dan menaruhnya di AsyncLocalStorage **hanya** bila `SIMULATION_ENABLED=true`, `NODE_ENV≠production`, dan aktor punya izin `sim.clock` (akun `simulator`, dibuat hanya oleh seed dev/demo). Selain itu header diabaikan. Pekerjaan latar (outbox → jurnal) memakai tanggal yang tersimpan di event, bukan jam.
3. **Urutan waktu dijaga oleh tutup periode**: simulator menutup bulan akuntansi di akhir tiap bulan simulasi; tulisan ke bulan tertutup ditolak seperti biasa.
4. **Simulator Python** (`vantor_data/sim`) menulis hanya lewat API: aktor per peran, hari demi hari, paralel (asyncio + httpx). Struk kasir lewat `/pos/sync` (tanggal bisnis lampau sudah didukung) dengan harga dihitung di Python (port aturan `pos-core`, diuji sama dengan API) dan batch besar.
5. **Bisa dilanjutkan**: `clientId` deterministik (uuid5 dari seed + hari + aktor + urutan) — kiriman ulang dijawab DUPLICATE; hari terakhir yang selesai disimpan di file state.

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Generator langsung ke DB | Sangat cepat | Melanggar aturan (stok, jurnal), logika ganda di Python | Q1 — data harus konsisten |
| Parameter tanggal di setiap endpoint | Eksplisit | Mengubah kontrak semua endpoint, bisa bocor ke pengguna | Header + izin lebih sempit |
| Memalsukan jam proses (faketime) | Tanpa ubah kode | Satu jam untuk semua request, merusak sesi & token | Tidak bisa paralel |

## Consequences
**Positif:** data setahun konsisten; simulator sekaligus uji integrasi & beban; jam bisa dipakai tes (tanggal tetap).
**Negatif:** refactor menyentuh banyak modul; run penuh berjam-jam.
**Risiko:** header bocor di produksi → tiga syarat sekaligus + uji; tanggal latar salah → event membawa tanggal bisnis; performa → ukur dengan `--profile small` dulu.

## Dependencies
ADR-007 (simulator lewat API), ADR-018 (periode fiskal & event terlambat), ADR-028 (sinkron offline). Membatasi: semua kode baru memakai `Clock`, bukan `new Date()`, untuk tanggal bisnis (aturan lint).
