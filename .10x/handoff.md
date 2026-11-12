# Handoff → Pemilik / DevOps (M6 Distribusi siap rilis v0.7.0)

Branch `feat/m6-distribution` (dari `main` 4d6a393), belum di-merge, belum di-push, belum di-tag.

Yang dibangun: lihat `decisions/sde/m6-distribution.md`; skema `decisions/dba/m6-distribution.md`; keamanan `decisions/security/m6-distribution.md`; hasil uji `decisions/qa/m6-distribution.md` dan `reviews/2026-11-12-m6-review.md`.

Langkah rilis (setelah pemilik setuju):
1. `git checkout main && git merge --no-ff feat/m6-distribution`
2. `git tag v0.7.0` → `git push origin main --tags` → pantau CI.
3. Lingkungan lain: `npx prisma migrate deploy` (migrasi `20261112090000_m6_distribution`), `pnpm db:seed` (peran Dispatcher/Sopir, armada, kru, akun sopir), lalu data dummy: `seed-master` → `seed-stock` → `seed-purchasing` → `accounting:replay` → `seed-accounting` → `seed-sales` → `seed-distribution`.

Perhatian:
- Surat jalan kini harus di-pick ke STAGING sebelum berangkat (juga tanpa trip). Surat jalan draf lama di DB perlu dibuatkan pick list dulu.
- Akun dengan peran Sopir saja diarahkan ke `/driver` setelah masuk.
- DB dev: periode Oktober 2026 belum ditutup (butir checklist lama, bukan dari M6).
