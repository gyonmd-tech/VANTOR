# Spec: M7c — POS Kasir perangkat & kontrol

**Tanggal:** 2026-11-14 · **Status:** Desain disetujui pemilik (3 bagian) · **Feature slug:** `m7c-pos-devices` · **Rilis:** v0.8.2 (± 3 minggu)
**Keputusan brainstorm:** Q1 **C** layar pelanggan: monitor kedua (BroadcastChannel, jalan offline) + perangkat terpisah dipasangkan lewat QR (server, online); Q2 **C** barang timbang: timbangan di meja kasir (serial, atau ketik manual) + barcode timbang EAN-13 awalan 2 (format di Pengaturan); Q3 **B** laporan kontrol per kasir + void dicatat (juga offline) + tanda otomatis bila lewat batas; Q4 **A** satu rilis.
**Dasar:** ADR-027 (lapisan driver + simulator), ADR-028 (sinkron offline), ADR-029 (baru), spec m7 P12/P13.

## Scope
| # | Fitur |
|---|---|
| C1 | Profil perangkat per terminal (`pos.terminals.device_profile`): printer (browser, browser senyap/kiosk, ESC/POS USB, ESC/POS serial, simulator), lebar 58/80, potong, laci saat tunai, layar pelanggan (mati, monitor, terpisah), timbangan (tidak ada, serial, simulator), EDC (tidak ada, simulator). Izin USB/serial disimpan di browser. Form di Toko › Terminal kasir |
| C2 | `ReceiptDoc` di `pos-core` (struk, retur, laporan sesi, Z; QR nomor struk) → renderer HTML & ESC/POS (tebal/besar, garis, QR, potong, kick laci) |
| C3 | Alur cetak: struk ke printer profil; laci terbuka bila ada tunai; gagal → pesan + "Cetak lewat browser"; simulator printer (panel struk + indikator laci); panduan kiosk `--kiosk-printing` di README |
| C4 | Layar pelanggan monitor kedua: `/pos/display`, BroadcastChannel per terminal (keranjang, total, hemat, bayar/kembalian, idle); jalan offline |
| C5 | Layar pelanggan terpisah: QR pemasangan (kode sekali pakai) → token layar hanya-baca; register mengirim snapshot (`POST /pos/display/snapshot`, device auth), layar membaca lewat SSE (`GET /pos/display/stream`); online saja |
| C6 | Kamera: tombol Scan kamera (BarcodeDetector + getUserMedia), disembunyikan bila tidak didukung; bunyi berhasil/gagal untuk semua scan |
| C7 | Barang timbang: `products.sold_by_weight`, harga per KG; panel Timbang (baca timbangan serial, tunggu stabil, simulator, ketik manual → dicatat `manual`) |
| C8 | Barcode timbang: Pengaturan `pos.weighedBarcode` {prefix "2", pluLength 5, value "WEIGHT"/"PRICE", decimals 3}; EAN-13 digit kontrol; PLU = barcode produk; label harga → qty = harga ÷ harga/kg (3 desimal) |
| C9 | EDC: antarmuka `PaymentTerminal.charge` (APPROVED/DECLINED/TIMEOUT, ref, 4 digit kartu); tombol Kirim ke EDC di Bayar; simulator; jalan offline |
| C10 | Retur tanpa struk (online, PIN selalu, alasan wajib, harga bersih terendah 30 hari toko itu atau harga ritel, maks Rp 200.000/retur & 3/kasir/hari, refund tunai/voucher) |
| C11 | Void: hapus baris, kurangi qty, batal keranjang → `pos.voids` (online di struk atau `POST /pos/voids`; offline event `VOID`) |
| C12 | Laporan Kontrol kasir per kasir per hari + tanda otomatis (Pengaturan `pos.control`: void > 5/sesi, retur tanpa struk > 3/hari, diskon manual > 3% penjualan, selisih laci ≥ 2× dalam 7 hari); hitungan "Kasir ditandai" di strip Toko |
| C13 | `seed-pos --days 14`: riwayat lewat sinkron offline (tanggal bisnis lampau), termasuk void, retur tanpa struk, berat manual, satu kasir mencurigakan |

## Aturan
- POS-R23: struk tersimpan sebelum dicetak; kegagalan perangkat tidak membatalkan transaksi.
- POS-R24: laci hanya dibuka oleh transaksi dengan tunai atau oleh "Uang laci" ber-PIN; setiap buka laci tercatat.
- POS-R25: barcode timbang ditolak bila digit kontrol salah atau PLU tidak dikenal.
- POS-R26: berat manual dan retur tanpa struk masuk laporan kontrol.
- POS-R27: retur tanpa struk hanya online, selalu PIN, harga = minimum harga bersih 30 hari (toko itu) atau harga ritel, dalam batas per retur & per kasir per hari, refund tunai/voucher.
- POS-R28: void tidak bisa dihapus; void offline diterima lewat sinkron bertanda tangan.
- POS-R29: token layar pelanggan hanya membaca snapshot terminal pasangannya, berlaku 30 hari, dicabut bersama terminal.

## Data
`pos.voids` (sesi, terminal, kasir, produk, satuan, qty, nilai, jenis LINE/QTY/CART, sale_id null, client_id, offline, occurred_at); `pos.returns.sale_id` boleh null + `no_receipt`; `pos.sale_lines.weight_source` (SCALE/MANUAL/BARCODE, null); `pos.display_pairings` (terminal, kode hash, token hash, dibuat, dipakai, kedaluwarsa); `core.products.sold_by_weight`; `pos.drawer_events` (sesi, alasan SALE/CASH_MOVE/TEST, waktu); Pengaturan `pos.noReceipt`, `pos.weighedBarcode`, `pos.control`.

## Test
Unit (ESC/POS bytes, EAN-13 timbang, parser timbangan, ambang kontrol, ReceiptDoc). Integration (retur tanpa struk: harga/batas/PIN/refund; void online & offline; laporan kontrol & tanda; pemasangan layar + token; drawer events). E2E dengan simulator (cetak & laci, layar pelanggan, timbangan & barcode timbang, EDC setuju/tolak, retur tanpa struk, laporan kontrol). Pytest `seed-pos --days`.
