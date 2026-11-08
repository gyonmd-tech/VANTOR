# ADR-002: Monorepo TypeScript (Next.js + NestJS) + Python untuk data

**Status:** Accepted (2026-11-08)
**Date:** 2026-11-08
**Feature:** sinergi-erp-foundation
**Author:** 10x-Team (Architect + Staff Engineer)

## Context
Pemilik project ingin mendalami ekosistem **Next.js** secara profesional dan juga memakai **Python** untuk mengolah data. Web, API, dan visualisasi 3D perlu berbagi tipe dan validasi agar tidak terjadi ketidakcocokan kontrak.

## Decision
- **Monorepo** dengan pnpm workspaces + Turborepo: `apps/web` (Next.js App Router), `apps/api` (NestJS), `apps/office-3d` (M9), `packages/contracts` (Zod, satu sumber kebenaran DTO), `packages/domain-kit`, `packages/ui`, `packages/config`.
- **Python** di `services/data` dikelola dengan uv, terpisah dari workspace pnpm. Python berinteraksi lewat REST API (tulis) dan role DB read-only (baca).
- UI: Tailwind + shadcn/ui, TanStack Query & Table, react-hook-form.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Multi-repo (web, api, data terpisah) | Isolasi penuh | Sinkronisasi kontrak manual, versi silang, overhead | Satu developer, perubahan sering lintas lapisan |
| Laravel + Inertia | Produktif, umum di Indonesia | Tidak sesuai tujuan belajar Next.js | Bertentangan dengan tujuan pemilik |
| Semua di Python (Django + React) | Satu bahasa backend dengan analitik | Next.js hanya jadi SPA, ekosistem TS terbelah | Tujuan utamanya ekosistem Next.js/TS |
| tRPC sebagai pengganti REST | Type-safety end-to-end tanpa kontrak | Tidak ramah untuk klien Python dan pihak ketiga | ERP butuh API REST terdokumentasi (OpenAPI) |

## Consequences
### Positive
- Satu PR bisa mengubah kontrak, API, dan UI sekaligus dengan tipe yang terjamin cocok.
- Python bebas memakai ekosistem data tanpa mengganggu build TS.

### Negative
- Dua toolchain (pnpm & uv) dan dua bahasa di CI.
- Kontrak Zod harus diekspos sebagai OpenAPI agar bisa dipakai Python (generate klien atau ditulis manual).

### Risks
- Versi Next.js/NestJS bergerak cepat. **Mitigasi:** kunci versi di lockfile, upgrade terjadwal per milestone.

## Dependencies
- ADR-001, ADR-007.
