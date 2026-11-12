# Handoff → M7 (M6 Distribusi dirilis v0.7.0)

M6 di-merge ke `main` (7d55f86), tag `v0.7.0`, CI hijau (run 43174882273). Langkah di bawah untuk memasang di lingkungan lain.

Yang dibangun: lihat `decisions/sde/m6-distribution.md`; skema `decisions/dba/m6-distribution.md`; keamanan `decisions/security/m6-distribution.md`; hasil uji `decisions/qa/m6-distribution.md` dan `reviews/2026-11-12-m6-review.md`.

Pasang di lingkungan lain: `npx prisma migrate deploy` (migrasi `20261112090000_m6_distribution`), `pnpm db:seed` (peran Dispatcher/Sopir, armada, kru, akun sopir), lalu data dummy: `seed-master` → `seed-stock` → `seed-purchasing` → `accounting:replay` → `seed-accounting` → `seed-sales` → `seed-distribution`.

Perhatian:
- Surat jalan kini harus di-pick ke STAGING sebelum berangkat (juga tanpa trip). Surat jalan draf lama di DB perlu dibuatkan pick list dulu.
- Akun dengan peran Sopir saja diarahkan ke `/driver` setelah masuk.
- DB dev: periode Oktober 2026 belum ditutup (butir checklist lama, bukan dari M6).
