# DBA — Index
Satu schema per modul (ADR-003). Migrasi maju saja; test tidak pernah reset DB.

## Fitur aktif
- [vantor-erp-foundation](vantor-erp-foundation.md)
- [m1b-master-data-hub](m1b-master-data-hub.md) — skema master data & harga
- [m4-accounting](m4-accounting.md) — schema accounting, trigger, indeks
- [m5-sales](m5-sales.md) — schema sales, reservasi CHECK
- [m6-distribution](m6-distribution.md) — schema distribution, CHECK kolektor, idempotensi
- [m7-pos](m7-pos.md) — schema pos, index unik parsial, client_id idempoten
- [m7b-pos-offline](m7b-pos-offline.md) — paket, snapshot, jatah nomor, Perlu dicek
- [m7c-pos-devices](m7c-pos-devices.md) — void append-only, retur tanpa struk (CHECK), layar & laci
- [m8-data-platform](m8-data-platform.md) — M8 data platform, analitik, ruang kerja
- [m9a-office-3d](m9a-office-3d.md) — index kursor outbox, mart timeline
- [m9b-assistant](m9b-assistant.md) — tabel ai_*, index kuota/log, retensi 90 hari
