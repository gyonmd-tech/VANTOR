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
