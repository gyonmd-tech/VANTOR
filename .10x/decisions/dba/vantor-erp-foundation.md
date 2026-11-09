# DBA — M0 (2026-11-09)

- **Migrasi:** `20261108171032_init_core` (schema `core`): companies, branches, users, roles, permissions, user_roles, role_permissions, user_branch_access, sessions, products, audit_log, outbox_events.
- **Tipe:** uang `numeric(18,2)`, waktu `timestamptz(6)`, id UUID v7 dari aplikasi.
- **Indeks:** products UNIQUE(company_id, code), UNIQUE(company_id, barcode), (company_id, is_active, name); audit_log (entity, entity_id), (company_id, at DESC); outbox (status, next_attempt_at), (aggregate_id); sessions (user_id), (expires_at).
- **Role:** `app_rw` pemilik DB dev (butuh CREATEDB untuk shadow DB Prisma); `analytics_ro` hanya SELECT lewat default privileges — terverifikasi tidak bisa UPDATE `core.products`.
- **Catatan:** barcode NULL tidak bentrok di UNIQUE (perilaku standar Postgres) — sesuai kebutuhan "barcode opsional".
- **Belum:** partial index outbox `WHERE status='PENDING'` (Prisma belum mendukung; tambahkan via migrasi SQL manual bila antrean besar, M4). Audit log belum dicabut hak UPDATE/DELETE-nya untuk `app_rw` — dilakukan saat role produksi dipisah dari pemilik schema.
