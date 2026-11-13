# DBA — M7a POS Kasir (2026-11-13)
- Schema `pos` (migrasi `20261112150000_m7_pos`): terminals, payment_providers, terminal_days, drawer_sessions, sales (+ lines, payments), returns (+ lines), vouchers (+ uses), cash_movements, attachments, overrides, store_deposits, provider_settlements. `core.user_profiles` + `pin_hash`, `pin_failed`, `pin_locked_until`, `pin_set_at`.
- **Index unik parsial (SQL manual):** satu sesi OPEN per terminal, satu sesi OPEN per kasir, satu hari OPEN per terminal — aturan register dijaga database, bukan hanya kode.
- **Idempoten:** `client_id` unik di hari, sesi, struk, retur, uang laci (ADR-025); tulisan ganda mengembalikan hasil yang sama.
- **CHECK:** qty/jumlah positif, metode pembayaran termasuk `EXCHANGE`, status sesi/hari, kondisi retur.
- **Kunci baris:** sesi `FOR UPDATE` saat tutup/tutup paksa; voucher `FOR UPDATE` saat dipakai.
- Jurnal: satu jurnal ringkas per sesi (sumber `POS_SESSION`) — jumlah baris jurnal tidak tumbuh per struk; movement POS/PRN dari modul POS dilewati event-poster (`STOCK_SOURCES_SUMMARIZED`, hanya bila sourceType DAN movementType POS/PRN).
- Migrasi memakai `migrate diff` + `migrate deploy`; tidak ada reset.
