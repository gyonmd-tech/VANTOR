# Handoff → M1 Core Platform

M0 selesai di `feat/m0-walking-skeleton`. Sebelum M1:
1. ~~Merge ke `main`, tag `v0.0.1`~~ — selesai 2026-11-09.
2. Pemilik memperdalam `docs/modules/core.md` (pertanyaan terbuka: harga per cabang, alamat kirim ganda, approval lewat HP) → status `Ready`.
3. Rinci task M1 di ROADMAP (EM + Senior Engineer) dan tulis ADR bila ada keputusan baru (mis. adopsi `@nestjs/outbox`, shadcn di `packages/ui`).

Pola wajib untuk modul baru (dari M0):
- API: tiru `apps/api/src/modules/core/products` (public/ domain/ application/ infrastructure/ http/), daftarkan permission di `src/modules/permissions.ts`.
- Web: hook URL di dalam `<Suspense>`; form pakai `useId()`; form "buat baru" di-reset setelah simpan; update URL daftar dengan `history.replaceState` dan batalkan debounce saat klik.
- Test: integration dengan data unik per run (tanpa reset DB); E2E pakai `getByRole`.
- Menjalankan lokal: `.claude/launch.json` (api, web) atau `pnpm dev`; build API = `pnpm --filter @vantor/api build`. Nest CLI (`npx nest g ...`) sudah bisa dipakai lagi di Node 26.
