# Status Project — Sinergi ERP

**Fase saat ini:** M0 selesai (Phase 4–5 untuk M0), menunggu merge & tag; berikutnya Phase 0–3 untuk M1 (Core Platform)
**Terakhir diupdate:** 2026-11-09

## Lingkungan
- Node 22.14 (disarankan upgrade), pnpm 10.34, uv 0.11, Python 3.12 (via uv), PostgreSQL 16.14 native, Chrome untuk E2E.

## Fase fondasi
- [x] Phase 0–3: brainstorming, strategi, desain (ADR-001..007 Accepted), planning M0
- [x] Phase 4: implementasi M0 — branch `feat/m0-walking-skeleton`
- [x] Phase 5: verifikasi M0 — `.10x/reviews/2026-11-09-qa-report.md`
- [ ] Merge ke `main` + tag `v0.0.1`
- [ ] Phase 6 (delivery) untuk demo: dijadwalkan M7 (deploy VPS)

## Hasil test M0
41 unit · 14 integration · 2 E2E · boundaries 0 pelanggaran · pytest/ruff lulus. CI GitHub belum dijalankan.

## Blocker / tindakan pemilik
- `pg_hba.conf` masih `trust` → kembalikan ke `scram-sha-256` (Administrator).
