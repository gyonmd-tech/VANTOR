# DBA — M9a Kantor 3D (2026-11-16)
- Migrasi `20261116090000_m9a_outbox_cursor`: index `core.outbox_events (company_id, id)` untuk kursor SSE & `Last-Event-ID`. Poller membaca `id > uuidv7Floor(now − 90 dtk)` (PK) maks 2.000 baris/detik.
- Mart `analytics.mart_office_timeline` (tabel, dibangun ulang tiap run): ± 90 baris/hari di data demo; dibaca per (company, event_date). Stok di bawah minimum dihitung dari saldo harian per produk×gudang (rentang antar hari bergerak) × `reorder_rules` aktif.
- Data yang ditulis sebelum perbaikan sesi UTC (v0.9.0) dikoreksi di dbt dengan `--vars '{app_ts_fix_hours: 7}'` (makro `app_ts`/`wib`).
