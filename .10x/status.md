# Status Project — Vantor ERP

**Fase saat ini:** M1a selesai (Phase 4–5); berikutnya Phase 0–3 untuk M1b
**Terakhir diupdate:** 2026-11-09

## Lingkungan
- Node 26.13 LTS (CI juga 26), pnpm 10.34, uv 0.11, Python 3.12 (via uv), PostgreSQL 16.14 native, Chrome untuk E2E.

## Fase fondasi
- [x] Phase 0–3: brainstorming, strategi, desain (ADR-001..007 Accepted), planning M0
- [x] Phase 4: implementasi M0 — branch `feat/m0-walking-skeleton`
- [x] Phase 5: verifikasi M0 — `.10x/reviews/2026-11-09-qa-report.md`
- [x] Merge ke `main` + tag `v0.0.1` (2026-11-09)
- [ ] Phase 6 (delivery) untuk demo: dijadwalkan M7 (deploy VPS)

## Hasil test M0
41 unit · 14 integration · 2 E2E · boundaries 0 pelanggaran · pytest/ruff lulus. CI GitHub hijau: https://github.com/gyonmd-tech/VANTOR/actions/runs/42553216879

## Blocker / tindakan pemilik
- Tidak ada blocker.
- 2026-11-09: Node di-upgrade ke 26.13; semua test lulus ulang.
- 2026-11-09: `pg_hba.conf` sudah kembali `scram-sha-256` (terverifikasi).

## M1a (2026-11-09)
- [x] Spec, ADR-009/010, rencana
- [x] API + web + seed
- [x] Verifikasi: 69 unit · 27 integration · 4 E2E · review `.10x/reviews/2026-11-09-m1a-review.md`
- [x] Merge ke main + tag v0.1.0; CI hijau (run 42580546124)
