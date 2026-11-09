# SDE — M0 Walking Skeleton (2026-11-09)

## Yang dibangun
| Area | Isi | Lokasi |
|---|---|---|
| Monorepo | pnpm workspaces + Turborepo, tsconfig bersama | `package.json`, `turbo.json`, `packages/config` |
| domain-kit | `Money`, `Quantity` (decimal.js), `Result`/`DomainError`, `uuidv7`, `Clock` | `packages/domain-kit` |
| contracts | Zod: auth, produk (create/update/list), Problem Details, paging | `packages/contracts` |
| API platform | Config tervalidasi, Prisma 7 + adapter-pg, session auth (Argon2id, cookie HttpOnly), CSRF double-submit, guard permission, Problem Details filter, validasi Standard Schema, audit log, outbox + worker (SKIP LOCKED, savepoint per event, backoff), sync permission | `apps/api/src/platform` |
| Modul identity | Login/logout/me, throttle login 5x/15 mnt | `apps/api/src/modules/core/identity` |
| Modul products | Pola acuan use case (otorisasi → transaksi → kunci → domain → simpan → outbox → audit), optimistic locking | `apps/api/src/modules/core/products` |
| Web | Login, app shell, daftar produk (cari/filter/paging di URL), form tambah/ubah dengan Zod bersama | `apps/web` |
| Data | Proyek uv, `check-db` memverifikasi role read-only | `services/data` |
| Infra/CI | Skrip setup PostgreSQL native, docker-compose alternatif, GitHub Actions | `infra/`, `.github/workflows/ci.yml` |

## Deviasi dari rencana
| Rencana | Kenyataan | Alasan |
|---|---|---|
| Docker Compose untuk Postgres | PostgreSQL 16 native (compose tetap tersedia) | Docker belum terpasang, Postgres 16 sudah ada |
| PostgreSQL 17+ | 16.14 | Versi terpasang; tidak ada fitur 17 yang dibutuhkan |
| `nest build` | `tsc` + `node --watch` (dev via `concurrently`) | Nest CLI 12 gagal di Node 22.14 (bug require(esm) cycle) |
| shadcn/ui di `packages/ui` | Komponen Tailwind sendiri di `apps/web/src/components/ui.tsx` | Menjaga M0 kecil; shadcn masuk M1 |
| Server Components untuk daftar | Client Components + TanStack Query | Cache Components Next 16 butuh pola Suspense yang lebih dalam; cukup untuk M0 |
| `prisma migrate reset` di test | `migrate deploy` + data unik per run | Tidak pernah menghapus data (Prisma juga memblokir reset oleh agen AI) |

## Bug yang ditemukan & diperbaiki saat verifikasi
1. Zod `partial()` dari field ber-default membuat update mereset `trackBatch` → skema update dibangun dari field tanpa default.
2. `Decimal.isPositive()` bernilai true untuk 0 → konversi UoM faktor 0 lolos → pakai `lte(0)`.
3. Barcode tidak bisa dikosongkan saat edit → `''` dipetakan ke `null` di skema update.
4. Next 16 menyimpan rute yang dikunjungi (React Activity) → id field duplikat → `useId()` per form, form tambah di-reset setelah simpan.
5. `usePathname()` di luar Suspense memblokir prerender rute dinamis → nav dipisah ke boundary Suspense; redirect `/` dipindah ke `next.config`.
6. Pencarian ter-debounce membatalkan klik ke halaman edit → timer dibatalkan pada klik di dalam daftar (capture phase).

## Tech debt
| ID | Hutang | Kapan dibayar |
|---|---|---|
| TD-1 | Throttle login in-memory (tidak aman untuk >1 instance API) | Sebelum deploy multi-instance (M7) |
| TD-2 | Belum ada OpenAPI (`/api/docs`) | M1 |
| TD-3 | UI kit belum shadcn/`packages/ui` | M1 |
| TD-4 | Outbox manual; evaluasi `@nestjs/outbox` bawaan Nest 12 | M4 (saat konsumen Accounting dibuat) |
| TD-5 | Belum ada pembersihan sesi kedaluwarsa | M1 |
| TD-6 | ~~Node 22.14 → upgrade supaya Nest CLI bisa dipakai~~ | Selesai 2026-11-09: Node 26.13, Nest CLI jalan lagi (build tetap `tsc`, CLI dipakai untuk generator) |
