# EM — M7 (2026-11-12)

## M7a → v0.8.0 (± 4 minggu)
1. Schema `pos` + PIN di profil + migrasi; kontrak; izin/peran/pengaturan/penomoran/akun & rekening sistem seed
2. Domain murni + unit test (total, bayar, voucher, diskon/PIN, bon, laci, MDR, retur, ringkasan jurnal)
3. Master: terminal (aktivasi/cabut), penyedia & MDR, PIN Kepala Toko (atur, verifikasi, kunci) + web
4. Hari terminal & sesi laci (buka, serah-terima, tutup, verifikasi, X/Z) + client_ops idempoten
5. Struk: harga/promo/pelanggan grosir, diskon + override, bayar campuran + voucher, bon → faktur M5, stok keluar (SUMMARY)
6. Retur dengan struk & tukar barang (kondisi → lokasi, refund tunai/voucher/asal, nota kredit bon)
7. Uang: cash drop, kas kecil (foto), setoran toko, pencairan EDC/QRIS
8. Jurnal ringkas sesi (accounting) + checklist Kas Laci/EDC/Voucher
9. Web `/pos` (keyboard-first, modal bayar/PIN/retur, struk 58/80 mm) + menu Toko/Keuangan + dashboard Kepala Toko + laporan
10. Docker Compose + README; `seed-pos`
11. Integration + E2E + state & rilis v0.8.0

## M7b → v0.8.1 (± 3 minggu) — offline penuh (ADR-025)
Rentang nomor terminal, salinan katalog/harga/promo/voucher/hash PIN di IndexedDB, hari & sesi & retur offline, antrean sinkron, konflik "Perlu dicek", E2E offline.

## M7c → v0.8.2 (± 3 minggu) — perangkat & kontrol (ADR-027)
ReceiptDoc → ESC/POS, WebUSB/WebSerial printer & laci, cetak kiosk, layar pelanggan, kamera, timbangan, EDC + simulator, retur tanpa struk + laporan kontrol, `seed-pos` lengkap.

### M7b rinci (2026-11-13, spec `specs/2026-11-13-m7b-pos-offline-design.md`, ADR-028)
1. `packages/pos-core` (pindah promo & aturan POS) + unit; API memakai paket baru
2. Schema: offline_packs, number_ranges, sync_issues, kolom offline/pack_version/occurred_at; kontrak
3. PIN kasir (profil) + `GET /pos/offline-pack` + jatah nomor (beri/perpanjang)
4. Penerimaan offline di API: hitung ulang per versi, docNo dari jatah, tanggal asli, urutan induk, Perlu dicek + aturan R17–R22
5. Web: IndexedDB (paket, antrean, struk lokal) + sinkron + hash-wasm PIN
6. Web: service worker `/pos`, penanda status, masuk PIN, kunci 24 jam, tombol "Butuh internet"
7. Back-office: tab Perlu dicek, info terminal, strip dashboard
8. Integration + E2E offline + `seed-pos --offline`
9. Docs, review, rilis v0.8.1

### M7c rinci (2026-11-14, spec `specs/2026-11-14-m7c-pos-devices-design.md`, ADR-029)
1. Schema & kontrak: voids, display_pairings, drawer_events, returns tanpa struk, weight_source, sold_by_weight, pengaturan noReceipt/weighedBarcode/control, device_profile
2. `pos-core`: ReceiptDoc, ESC/POS, barcode timbang, parser timbangan, ambang kontrol + unit
3. API: retur tanpa struk, void (online & sync), laporan kontrol & tanda, pemasangan layar + SSE, drawer events, profil perangkat
4. Web: lapisan perangkat (printer browser/kiosk/ESC-POS USB/serial/simulator, laci), cetak dari ReceiptDoc
5. Web: layar pelanggan (monitor + terpasang), kamera, timbangan & barcode timbang, EDC + simulator
6. Web: retur tanpa struk, void, laporan Kontrol kasir, strip dashboard, form profil perangkat & pengaturan
7. `seed-pos --days 14` + integration + E2E simulator
8. Docs, review, rilis v0.8.2
