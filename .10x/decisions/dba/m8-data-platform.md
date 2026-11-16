# DBA — M8 Data Platform (2026-11-15)
- Migrasi `20261115090000_m8_workspaces`: `core.user_profiles.last_workspace`, `open_last_on_login` (default true).
- Migrasi `20261115100000_m8_reorder_proposals`: `inventory.reorder_proposals` (index company+status, product+warehouse+status), CHECK status & `proposed_max >= proposed_min >= 0`. Usulan lama untuk produk+lokasi yang sama → SUPERSEDED; kedaluwarsa dihitung saat dibaca/diputus.
- Schema `analytics` milik dbt (role `analytics_ro`: SELECT ke schema modul, CREATE di `analytics`); API membaca lewat grant `SELECT` ke `app_rw` yang diberikan dbt di `on-run-end`. Mart ditulis ulang penuh tiap run (tabel), staging = view.
- Rekonsiliasi di dbt: total pendapatan mart = baris struk + faktur; qty posisi stok = buku stok (jumlah pergerakan) per produk × gudang.
- `vantor_demo`: database terpisah milik `app_rw` (punya CREATEDB); default privilege diset sebelum migrasi agar `analytics_ro` bisa membaca tabel baru.
- Volume target run penuh: ± 270 rb struk, 1,5 jt pergerakan stok — index yang ada (`stock_movements(company_id, occurred_at)`, `sales(sale_date)`) cukup untuk mart; dbt membaca sekali per run.
