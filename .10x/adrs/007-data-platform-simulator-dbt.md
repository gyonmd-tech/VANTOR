# ADR-007: Simulator lewat API + dbt read-only untuk analitik

**Status:** Accepted (2026-11-08)
**Date:** 2026-11-08
**Feature:** sinergi-erp-foundation
**Author:** 10x-Team (Architect + DBA)

## Context
Pemilik project ingin memainkan alur data dengan Python dan membutuhkan data dummy yang **kompleks dan banyak** (12 bulan, ratusan ribu transaksi) untuk demo dan AI Office 3D. Data dummy harus konsisten dengan aturan bisnis, dan analitik tidak boleh membebani atau merusak data transaksi.

## Decision
1. **Simulator Python** (`services/data/simulator`) membuat data dengan **memanggil REST API** sebagai aktor-aktor bisnis (purchasing, salesman, kasir, sopir, finance), hari demi hari, dengan parameter dari studi kasus. API menyediakan `SIMULATION_CLOCK` untuk tanggal mundur, **hanya** di non-produksi.
2. **dbt (dbt-postgres)** mentransformasi data dari schema modul ke schema `analytics` (staging → intermediate → marts) memakai role `analytics_ro`.
3. Hasil analitik yang perlu masuk ke sistem (saran reorder, skor risiko) dikirim **lewat API**, tidak ditulis langsung ke tabel transaksi.
4. Tools: uv, Polars, httpx (async), Faker `id_ID`, statsmodels, Jupyter.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Seed SQL/TS langsung ke tabel | Sangat cepat | Bisa melanggar aturan bisnis, tidak menguji sistem | Data demo harus terbukti konsisten (invarian) |
| Simulator di TypeScript | Satu bahasa | Kehilangan tujuan belajar data Python | Pemilik ingin Python untuk data |
| Python membaca langsung tanpa dbt (pandas ad-hoc) | Cepat dicoba | Transformasi tersebar, tidak teruji, tidak terdokumentasi | dbt memberi lineage, test, dan dokumentasi model |
| Data warehouse terpisah (DuckDB/ClickHouse) | Analitik lebih cepat | Infrastruktur dan sinkronisasi tambahan | Skema `analytics` di Postgres cukup untuk volume ini. DuckDB bisa dipakai lokal di notebook |

## Consequences
### Positive
- Data dummy dijamin konsisten, dan simulator sekaligus menjadi uji integrasi & beban.
- Alur data rapi dan teruji (dbt tests) serta mudah dijelaskan di portofolio.

### Negative
- Simulasi 12 bulan lewat API butuh waktu (perkiraan puluhan menit sampai beberapa jam).
- API butuh fitur khusus simulasi (clock, endpoint batch) yang harus dijaga agar tidak aktif di produksi.

### Risks
- Simulasi terlalu lambat. **Mitigasi:** paralelisme per aktor, endpoint batch untuk POS, profil `small`, dan snapshot DB hasil simulasi (`pg_dump`) untuk dipakai ulang.

## Dependencies
- ADR-002, ADR-003, ADR-005.
