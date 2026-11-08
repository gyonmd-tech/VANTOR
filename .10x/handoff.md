# Handoff — M0 berjalan (Phase 4 Implementation)

Branch: `feat/m0-walking-skeleton` (commit 1a67ccf). Kode M0 selesai ditulis, **belum diverifikasi terhadap DB**.

Sudah lulus tanpa DB: unit test domain-kit (14), contracts (10), api (17); typecheck api & web; lint web; boundary check; pytest + ruff.

Menunggu: pemilik menjalankan `infra\db\setup-local.ps1` (butuh password superuser postgres, diketik sendiri di Terminal tab "db setup").

Setelah DB siap:
1. `cd apps/api && npx prisma migrate dev --name init_core` (buat migrasi pertama, commit folder prisma/migrations)
2. `pnpm db:seed`
3. `pnpm test:integration` lalu `pnpm test:e2e`
4. `cd services/data && uv run check-db`
5. Tulis decisions/sde & dba, update ROADMAP/jurnal/CHANGELOG, tag v0.0.1

Catatan teknis: Node 22.14 punya bug require(esm) yang membuat Nest CLI gagal, jadi build API memakai `tsc` (bukan `nest build`). Disarankan upgrade Node ke 22 terbaru / 24 LTS.
