# Architect — M9a Kantor 3D (2026-11-15)
- ADR-033: `/office` di apps/web, R3F + drei lewat dynamic import (`ssr: false`); tata letak, zona ↔ entitas, dan 10 peran sebagai data di `contracts/office.ts`; aset dari bentuk dasar + tekstur pixel; satu `OfficePlayer` (Zustand) untuk Replay & Live; HUD = DOM di atas canvas; mode ringkas tanpa WebGL.
- ADR-034: SSE `GET /events/stream` dari baris outbox ter-commit (kursor uuidv7, satu hub poll 1 dtk per instance), pemetaan ke `OfficeEvent` di modul `office`, tanpa data pribadi, filter perusahaan + cabang, `Last-Event-ID`, heartbeat 20 dtk, maks 3 koneksi per pengguna.
- Replay dari mart dbt `mart_office_timeline` (pola ADR-031): modul `office` membaca schema `analytics` + outbox saja; tidak mengimpor modul lain kecuali facade ringkasan yang sudah publik.
- Mode gagal: WebGL tidak ada → mode ringkas; SSE putus → sambung ulang + `KPI_SNAPSHOT`; mart basi → `refreshedAt` tampil + tanda; event tak dikenal → diabaikan.
- Batas modul (dependency-cruiser): `office` tanpa tulis; web memuat `three`/R3F hanya dari `app/(app)/office/**` dan `features/office/**`.
