# DBA — M7b POS offline (2026-11-13)
- Migrasi `20261113090000_m7b_pos_offline`: `price_snapshots` (PK hash isi), `offline_packs` (kunci per pengguna, berlaku 24 jam), `number_ranges` (unik terminal+awal, CHECK batas, satu ACTIVE per terminal), `sync_issues` (unik jenis+clientId, CHECK jenis & status); kolom `offline`, `pack_id`, `occurred_at`; `terminals.last_sync_at`, `queue_reported`.
- Index unik "satu sesi OPEN per kasir" kini `WHERE NOT offline`: bentrok offline dilaporkan (SESSION_CLASH), tidak ditolak. Satu sesi OPEN per terminal tetap mutlak.
- Snapshot harga disimpan sekali per isi (dedup) — paket tiap 15 menit tidak menggandakan data harga.
- Idempoten tetap lewat `client_id` unik per entitas; entitas offline memakai `clientId` sebagai PK.
