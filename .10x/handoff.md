# Handoff → SDE (M6 Distribusi)

Spec: `.10x/specs/2026-11-11-m6-distribution-design.md` · ADR-022 (picking STAGING & trip), ADR-023 (offline idempoten), ADR-024 (Kas Sopir & Tutup trip) · rencana 11 tugas: `decisions/engineering-manager/m6-distribution.md`.

Titik sambung:
- DO M5 (`sales.deliveries`) tetap sumber status; picks di `sales.so_reservations` dipindah ke STAGING saat pick, sehingga `issueReserved` saat berangkat tidak berubah.
- Transfer M2: APPROVED → ship (SHIPPED) → diterima Kepala Toko; trip memanggil ship saat berangkat.
- RCV M5 mendapat kolektor karyawan (sopir); Kas Sopir = rekening kas sistem per karyawan (1-1170.nn).
- Pola wajib tetap: facade `public/`, approval via event, kode error → HTTP, migrasi `migrate diff` + `deploy` (+ SQL manual), izin 3 bagian, build `dist` + restart API dev, Zod `.optional()` di luar union, Suspense untuk hook URL/tanggal, E2E `workers: 1`.
- Data dummy: `seed-master` → `seed-stock` → `seed-purchasing` → `accounting:replay` → `seed-accounting` → `seed-sales` → `seed-distribution` (baru).
