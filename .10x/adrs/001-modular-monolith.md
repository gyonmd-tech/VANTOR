# ADR-001: Modular monolith dengan NestJS

**Status:** Accepted (2026-11-08)
**Date:** 2026-11-08
**Feature:** sinergi-erp-foundation
**Author:** 10x-Team (Architect + Staff Engineer)

## Context
Sinergi ERP punya 7 modul inti yang saling terkait erat (posting GR harus menambah stok di transaksi yang sama). Developer-nya satu orang, dengan waktu terbatas, dan sistem harus bisa dikembangkan bertahun-tahun serta mungkin dipecah nanti. Python dan aplikasi sopir/kasir juga butuh API yang stabil.

## Decision
Satu aplikasi backend **NestJS** sebagai modular monolith. Setiap modul punya folder sendiri dengan lapisan `public/ domain/ application/ infrastructure/ http/`. Modul lain hanya boleh meng-import `public/`. Batas ini ditegakkan oleh lint (dependency-cruiser) di CI. Next.js murni lapisan tampilan.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Microservices per modul | Skalabilitas & deploy independen | Transaksi terdistribusi (saga), banyak infrastruktur, debugging sulit | Biaya operasional terlalu tinggi untuk 1 developer. Kebutuhan skala belum ada |
| Next.js full-stack (Server Actions/Route Handlers) | Satu app, cepat di awal | Logika bisnis bercampur UI, batas modul lemah, API untuk Python/driver jadi kelas dua | ERP butuh domain layer yang tegas dan API sebagai produk |
| Express/Fastify tanpa framework | Ringan, bebas | Harus membangun DI, modul, validasi, guard sendiri | NestJS memberi struktur modul bawaan yang cocok dengan ERP |

## Consequences
### Positive
- Satu proses, satu transaksi DB untuk alur kritis, mudah di-debug dan di-deploy.
- Struktur modul seragam, sehingga modul baru (HR, Manufaktur) tinggal mengikuti pola.
- Modul bisa diekstrak menjadi service nanti karena komunikasinya sudah lewat facade/event.

### Negative
- Satu deploy untuk semua modul: bug di satu modul bisa menjatuhkan API.
- Butuh disiplin batas modul (dibantu lint).

### Risks
- Batas modul bocor seiring waktu. **Mitigasi:** lint batas di CI, larangan query lintas schema, review di setiap milestone.

## Dependencies
- ADR-003 (schema per modul), ADR-005 (outbox).
