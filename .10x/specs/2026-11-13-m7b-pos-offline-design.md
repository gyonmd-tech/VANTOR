# Spec: M7b — POS Kasir offline penuh

**Tanggal:** 2026-11-13 · **Status:** Desain disetujui pemilik (3 bagian) · **Feature slug:** `m7b-pos-offline` · **Rilis:** v0.8.1 (± 3 minggu)
**Keputusan brainstorm:** Q1 **B** harga terminal berlaku (rumus bersama, versi paket harga disimpan; server menghitung ulang, selisih → Perlu dicek); Q2 **C** offline tunai + non-tunai dengan referensi, voucher hanya online; Q3 **C** service worker, buka ulang tanpa internet, batas offline 24 jam; Q4 **C** PIN kasir 6 digit, hash di terminal ≤ 24 jam; Q5 **B** retur offline hanya struk terminal itu (7 hari), tanpa voucher, tukar boleh.
**Dasar:** ADR-025 (offline-first), ADR-028 (baru: paket offline, jatah nomor, sinkron, Perlu dicek), ADR-023 (antrean idempoten M6), spec m7 P11.

## Scope
| # | Fitur |
|---|---|
| B1 | Paket `@vantor/pos-core`: harga/promo (pindah dari `core/pricing/domain`), total struk, bayar, otoritas diskon, retur, laci — dipakai API & register |
| B2 | `GET /pos/offline-pack`: versi (hash), berlaku 24 jam, katalog + harga ritel toko + promo + PPN, batas, penyedia, hash PIN kasir & Kepala Toko toko itu, jatah nomor, struk terminal 7 hari; versi harga disimpan di `pos.offline_packs` |
| B3 | PIN untuk kasir (satu `pin_hash` per pengguna: masuk offline + override bila punya izin); verifikasi argon2 di browser (`hash-wasm`) |
| B4 | Jatah nomor `pos.number_ranges`: blok 500 per terminal, format `{TERMINAL}-{000501}`, minta blok baru saat sisa ≤ 20 %; nomor offline = nomor resmi |
| B5 | Register offline: IndexedDB (paket, antrean, struk lokal, status hari/sesi), service worker untuk `/pos`, masuk & serah-terima dengan PIN kasir, hari/sesi/struk/retur/tukar/cash drop/kas kecil offline; bon, grosir, voucher, retur tanpa struk, setoran, pencairan, aktivasi → "Butuh internet" |
| B6 | Sinkron: antrean berurutan ke endpoint yang ada dengan `clientId`, `occurredAt`, `packVersion`, `offline`; urutan hari → sesi → struk/retur/uang → tutup; jurnal sesi pada tanggal bisnis asli |
| B7 | Server menerima struk offline: hitung ulang dengan versi paket; sama → diterima; beda → angka terminal tetap, `PRICE_DIFF` di Perlu dicek; stok keluar dengan tanggal asli (toko boleh minus) |
| B8 | `pos.sync_issues` (Perlu dicek): PRICE_DIFF, PIN_INVALID (kedaluwarsa/dicabut/izin hilang), SESSION_CLASH, RETURN_EXCEEDS, NUMBER_OUT_OF_RANGE; tab di Toko → Sesi & struk, selesaikan dengan catatan; jumlah terbuka di strip dashboard |
| B9 | Kunci 24 jam sejak paket terakhir; terminal dicabut → 403 → hapus paket, hash PIN, struk lokal |
| B10 | UI: penanda Online / Offline (n menunggu, sisa jam) / Menyinkronkan, banner, tanda "offline" di struk, layar masuk PIN, layar kunci; Terminal: sinkron terakhir, sisa jatah nomor, antrean dilaporkan |
| B11 | `seed-pos --offline`: satu sesi offline per toko dengan satu selisih harga |

## Aturan
- POS-R17: total struk offline dihitung `pos-core` dengan paket yang berlaku; server tidak pernah mengubah angka struk yang diterima.
- POS-R18: transaksi offline tidak dibatalkan otomatis; setiap ketidakcocokan menjadi satu baris Perlu dicek (unik per jenis + entitas).
- POS-R19: paket offline kedaluwarsa 24 jam setelah dibuat; register tidak membuat transaksi baru setelahnya sampai paket baru diambil.
- POS-R20: nomor struk offline harus di dalam jatah aktif terminal; di luar jatah tetap diterima + NUMBER_OUT_OF_RANGE.
- POS-R21: override offline sah bila penyetuju masih punya `pos.override.approve` di cabang itu dan `pin_set_at` ≤ waktu paket; selain itu PIN_INVALID.
- POS-R22: retur offline hanya untuk struk terminal itu; server memeriksa qty sisa saat diterima, kelebihan → RETURN_EXCEEDS (retur tetap tercatat).

## Data
`pos.offline_packs` (terminal, versi hash, dibuat, berlaku sampai, isi harga/promo JSON), `pos.number_ranges` (terminal, awal, akhir, berikut, status), `pos.sync_issues` (jenis, entitas, terminal, kasir, detail JSON, angka terminal vs server, status OPEN/RESOLVED, catatan, penyelesai), kolom `offline`, `pack_version`, `occurred_at` (sudah ada di sebagian) di sales/returns/cash_movements/sessions/days; `pos.terminals.last_sync_at`, `queue_reported`.

## Keamanan
Paket hanya untuk perangkat aktif dan hanya pengguna toko itu; hanya hash PIN (argon2), tanpa password; tanpa data pelanggan grosir; dihapus saat cabut/logout; override offline diaudit ulang (POS-R21).

## Test
Unit `pos-core` (hasil sama di API & browser), jatah nomor, kunci 24 jam. Integration: replay idempoten, PRICE_DIFF, PIN_INVALID, SESSION_CLASH, RETURN_EXCEEDS, jatah habis/di luar, jurnal sesi offline seimbang di tanggal asli, terminal dicabut. E2E: offline (Playwright) → jual tunai & QRIS → muat ulang offline (SW) → serah-terima PIN kasir → retur → tutup sesi → online → sinkron → jurnal & Perlu dicek. Pytest `seed-pos --offline`.
