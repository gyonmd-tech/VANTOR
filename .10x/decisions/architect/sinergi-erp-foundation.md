# Architect — sinergi-erp-foundation (2026-11-08)
- **Komponen:** apps/web (Next.js), apps/api (NestJS modular monolith), apps/office-3d (M9), packages/{contracts,domain-kit,ui,config}, services/data (Python), PostgreSQL.
- **Batas:** modul hanya meng-import `public/` modul lain, tanpa query lintas schema. Ditegakkan dengan dependency-cruiser.
- **Konsistensi:** dokumen + stok atomik (facade dalam transaksi, ADR-004). Jurnal/notifikasi/3D eventual via outbox (ADR-005).
- **Mode gagal:** event gagal masuk FAILED, terlihat di halaman admin, dan memblokir tutup periode. Kontensi lock SKU laris ditangani dengan urutan lock + transaksi pendek. Internet toko putus ditangani dengan retry idempoten (ADR-006).
- **Detail:** docs/foundation/05, 06.
