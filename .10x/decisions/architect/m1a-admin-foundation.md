# Architect — M1a (2026-11-09)
- **Modul API baru** di `apps/api/src/modules/core/`: `organization` (cabang, gudang, lokasi), `users` (user & peran, akun saya), `settings`, `numbering` (format + `NumberingFacade.next`), `approvals` (aturan, `ApprovalFacade`, keputusan, inbox), `system` (analitik, event, audit, sesi).
- **Arah ketergantungan:** modul bisnis → `core/*/public` (facade). Core tidak pernah memanggil modul bisnis; hasil approval lewat outbox (ADR-010).
- **Pengecualian baca:** hanya `core/system` membaca tabel platform (ADR-009).
- **Mode gagal:** event approval gagal diproses → terlihat & bisa diulang di Analitik Sistem; nomor dokumen ikut rollback.
- **ADR:** 009 (admin, settings, system), 010 (approval & numbering).
