# ADR-003: PostgreSQL, satu schema per modul, Prisma

**Status:** Accepted (2026-11-08)
**Date:** 2026-11-08
**Feature:** sinergi-erp-foundation
**Author:** 10x-Team (Architect + DBA)

## Context
ERP butuh transaksi ACID yang kuat, angka desimal yang presisi, laporan SQL kompleks, dan data yang bisa dibaca Python. Batas modul (ADR-001) perlu dicerminkan di database.

## Decision
- **PostgreSQL 17+** sebagai satu-satunya database v1 (termasuk antrean outbox).
- **Satu schema per modul**: `core`, `inventory`, `purchasing`, `sales`, `pos`, `distribution`, `accounting`, dan `analytics` (milik dbt).
- FK lintas schema hanya ke `core` (master). Antar modul transaksi tidak ada FK, cukup referensi ID.
- **Prisma** (multi-file schema + `multiSchema`) untuk CRUD & migrasi. Raw SQL (`$queryRaw` dengan parameter) untuk laporan dan operasi stok yang butuh `SELECT ... FOR UPDATE`.
- Uang `numeric(18,2)`, qty `numeric(18,4)`, waktu `timestamptz`, ID UUID v7, `company_id` di semua tabel transaksi.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Drizzle ORM | Dekat dengan SQL, ringan, kontrol penuh | Ekosistem/tooling migrasi lebih muda, lebih banyak kode manual | Prisma lebih produktif untuk ratusan tabel CRUD. Raw SQL tetap tersedia untuk kasus berat |
| TypeORM | Default NestJS lama | Bug & pemeliharaan kurang aktif, tipe lemah | Risiko jangka panjang |
| MySQL | Hosting murah | Fitur lebih sedikit (partial index, CHECK lama, jsonb) | PostgreSQL lebih cocok untuk ERP & analitik |
| Satu schema `public` dengan prefix tabel | Sederhana | Batas modul tidak terlihat, izin role sulit dipisah | Schema memudahkan izin role `analytics_ro` dan ekstraksi modul |

## Consequences
### Positive
- Izin DB per schema (Python hanya baca), batas modul terlihat jelas di DB.
- Satu transaksi bisa mencakup beberapa schema bila dibutuhkan (dokumen + stok).

### Negative
- Prisma kurang fleksibel untuk query kompleks, sehingga sebagian logika memakai SQL mentah.
- Constraint lintas modul (tanpa FK) harus dijaga di aplikasi dan diuji dengan invarian.

### Risks
- Performa Prisma pada operasi massal (simulator). **Mitigasi:** endpoint batch dan `createMany`/SQL untuk jalur panas, ukur di M8.

## Dependencies
- ADR-001. Memengaruhi ADR-004, ADR-005, ADR-007.
