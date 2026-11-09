# ADR-009: Area Administrasi, penyimpanan pengaturan, dan analitik sistem

**Status:** Accepted (2026-11-09)
**Date:** 2026-11-09
**Feature:** m1a-admin-foundation
**Author:** 10x-Team (Architect + Staff Engineer)

## Context
Pemilik ingin satu tempat untuk master data, pengaturan, analitik sistem, dan pengolahan data. Pengaturan bertambah terus (profil perusahaan, pajak, nanti toleransi PO, batas diskon, dll.) dan harus tervalidasi serta teraudit. Analitik sistem butuh data dari banyak tabel internal (outbox, audit, sesi, statistik Postgres).

## Decision
1. **Satu web app, route group `/admin`** dengan layout & navigasi sendiri. Tiap seksi digating permission di API (UI hanya menyembunyikan). Tidak ada app terpisah.
2. **Pengaturan = tabel `core.settings` (company_id, key, value jsonb, version)** dengan **skema Zod per key** di `packages/contracts` (`SETTINGS_SCHEMAS`). API menolak key tak dikenal dan nilai tak valid; nilai default berasal dari skema bila belum disimpan. Perubahan diaudit (before/after).
3. **Analitik sistem** adalah modul `core/system` yang **hanya membaca** tabel platform (`outbox_events`, `audit_log`, `sessions`) dan katalog Postgres (`pg_stat_user_tables`, `pg_database_size`). Ini satu-satunya modul yang boleh membaca tabel milik platform secara langsung; modul bisnis tetap tidak.
4. Aksi admin yang mengubah sesuatu (ulangi event, cabut sesi) lewat endpoint terpisah dengan permission `core.system.manage` dan diaudit.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| App admin terpisah (`apps/admin`) | Isolasi | Duplikasi auth/UI kit, deploy ganda | Satu developer; permission sudah cukup memisahkan |
| Pengaturan sebagai kolom di `companies` | Tipe kuat di DB | Migrasi setiap ada pengaturan baru | Pengaturan bertambah tiap milestone |
| Pengaturan key-value tanpa skema | Fleksibel | Data rusak tak terdeteksi | Validasi Zod memberi fleksibilitas + keamanan |
| Analitik sistem lewat Prometheus/Grafana | Standar industri | Infrastruktur tambahan | Belum perlu; bisa ditambah di fase SRE (M7) |

## Consequences
### Positive
- Admin punya satu tempat kerja; pengaturan baru cukup menambah skema Zod.
### Negative
- jsonb tidak bisa di-FK/di-index per field (tidak dibutuhkan untuk pengaturan).
### Risks
- Statistik `pg_stat_user_tables.n_live_tup` adalah perkiraan → ditampilkan sebagai "± baris".

## Dependencies
ADR-001, ADR-003, ADR-005.
