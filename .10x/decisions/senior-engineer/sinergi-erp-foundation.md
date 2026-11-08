# Senior Engineer — sinergi-erp-foundation / M0 (2026-11-08)
- **Bagian rawan M0:** (1) Prisma multiSchema + migrasi awal dengan role terpisah, (2) session cookie lintas origin web↔api di dev (pakai `rewrites` Next.js ke `/api` agar satu origin), (3) worker outbox yang aman diulang (`SKIP LOCKED`).
- **Pendekatan auth:** session di tabel `core.sessions` + Argon2id, guard global, decorator `@RequirePermission()`.
- **Test M0:** Vitest untuk domain-kit, integration dengan DB test (schema dibuat ulang setiap run), Playwright untuk alur login → tambah produk.
