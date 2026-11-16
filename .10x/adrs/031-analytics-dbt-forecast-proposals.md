# ADR-031: Schema analitik dari dbt, modul API baca-saja, forecast → usulan min/max

**Status:** Accepted (2026-11-14) · **Feature:** m8-data-platform · **Author:** 10x-Team (Architect + DBA + Staff Engineer) · **Rincian dari:** ADR-007

## Context
Menu Analitik (Q3 B) butuh tren setahun, ABC/XYZ, umur stok/piutang, anomali kasir, kinerja kirim. Query berat seperti ini tidak boleh membebani tabel operasional saat jam kerja, dan modul operasional tidak boleh saling membaca tabel. Forecast harus berguna untuk keputusan tanpa mengambil alih operasional (Q4 A).

## Decision
1. **dbt-postgres** membaca schema modul lewat role `analytics_ro` (SELECT saja) dan menulis schema `analytics` (staging → intermediate → marts). Uji dbt + rekonsiliasi ke sumber. Setiap run menulis `analytics.refresh_log`.
2. **Modul API `analytics`** hanya membaca schema `analytics` (SQL tertulis, tanpa Prisma model untuk mart), tanpa impor dari modul lain (dependency-cruiser). Jawaban membawa `refreshedAt`. Angka real-time tetap dari facade modul.
3. **Forecast & ABC/XYZ di Python** (Polars + statsmodels) membaca mart, menulis `analytics.forecast_daily` & `forecast_accuracy`.
4. **Usulan min/max lewat API**, bukan tulis langsung: `inventory.reorder_proposals` dengan status; akun layanan `reorder.propose` mengirim, Manajer Purchasing `reorder.approve` memutuskan; persetujuan mengubah min/max aktif lewat jalur yang sudah ada + audit.

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Query analitik langsung di modul | Tanpa pipeline | Beban di tabel operasional, logika tersebar | Tidak skala ke 1,5 jt baris |
| Materialized view Postgres tanpa dbt | Sederhana | Tanpa uji, lineage, dokumentasi | dbt sudah rencana fondasi (doc 10) |
| Forecast langsung menulis min/max | Otomatis | Tanpa kendali manusia, sulit diaudit | DP-R04 |

## Consequences
**Positif:** analitik terpisah dari operasional; uji data otomatis; forecast terkendali.
**Negatif:** data analitik tidak real-time (maks. 1 jam); ada dua bahasa (SQL dbt, Python).
**Risiko:** mart salah tanpa ketahuan → uji rekonsiliasi; role DB terlalu luas → `analytics_ro` hanya SELECT.

## Dependencies
ADR-007 (dbt read-only), ADR-030 (data riwayat), titik reorder min/max M2 (spec m2 C9). Membatasi M9: AI Office membaca `analytics`, bukan tabel modul.
