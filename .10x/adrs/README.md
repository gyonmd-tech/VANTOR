# Architecture Decision Records (ADR)

ADR mencatat **keputusan struktural yang sulit diubah**, beserta alasan dan alternatifnya. ADR yang sudah `Accepted` **tidak diedit**. Kalau keputusan berubah, tulis ADR baru dengan status `Supersedes ADR-NNN`.

| ADR | Judul | Status |
|---|---|---|
| [001](001-modular-monolith.md) | Modular monolith dengan NestJS | Proposed |
| [002](002-monorepo-typescript-python.md) | Monorepo TypeScript (Next.js + NestJS) + Python untuk data | Proposed |
| [003](003-postgres-schema-per-module-prisma.md) | PostgreSQL, satu schema per modul, Prisma | Proposed |
| [004](004-stock-ledger-moving-average.md) | Stock ledger append-only + moving average + facade sinkron | Proposed |
| [005](005-transactional-outbox.md) | Transactional outbox untuk event lintas modul | Proposed |
| [006](006-pos-online-first.md) | POS online-only di v1 | Proposed |
| [007](007-data-platform-simulator-dbt.md) | Simulator lewat API + dbt read-only untuk analitik | Proposed |

Status menjadi `Accepted` setelah pemilik project menyetujui spec `.10x/specs/2026-11-08-sinergi-erp-design.md`.

## Template

```markdown
# ADR-NNN: <Judul>

**Status:** Proposed | Accepted | Superseded by ADR-NNN
**Date:** YYYY-MM-DD
**Feature:** <feature-slug>
**Author:** 10x-Team (Architect + Staff Engineer)

## Context
## Decision
## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
## Consequences
### Positive
### Negative
### Risks
## Dependencies
```
