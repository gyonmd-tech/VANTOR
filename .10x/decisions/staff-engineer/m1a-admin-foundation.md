# Staff Engineer — M1a (2026-11-09)
- Semua modul baru mengikuti pola `core/products` (public/domain/application/infrastructure/http) dan daftar permission di `src/modules/permissions.ts`.
- Aturan domain murni (format nomor, pembentukan langkah approval, validasi peran/user) diuji unit tanpa DB.
- Kontrak Zod baru di `packages/contracts` per area: `organization`, `users`, `settings` (skema per key), `numbering`, `approvals`, `system`.
- Web: area `/admin` memakai komponen bersama baru `PageHeader`, `DataTable` sederhana, `Dialog` native `<dialog>`; semua hook URL di dalam `<Suspense>`; form pakai `useId()`; E2E pakai `getByRole`.
- Permission baru: `core.branch.view|manage`, `core.user.view|manage`, `core.role.manage`, `core.setting.view|manage`, `core.numbering.manage`, `core.approval_rule.manage`, `core.approval.decide`, `core.system.view|manage`, `core.audit.view`.
