# SDE — M7c POS perangkat & kontrol (2026-11-14)

## Dibangun
- `packages/pos-core`: `receipt-doc.ts` (blok teks/baris/garis/QR, struk & retur, kolom 58/80 mm), `escpos.ts` (`encodeEscPos`: tebal/besar, garis, QR, potong, kick laci), `scale.ts` (EAN-13, `parseWeighedBarcode`, `weighedQty`, `parseScaleLine`), `control.ts` (`controlFlags`).
- API: `PosControlsService` (void, buka laci, laporan kontrol & rincian, hitungan kasir ditandai), `PosDisplayService` (kode → token, snapshot, polling), retur tanpa struk di `PosReturnsService` (harga, batas, PIN), `deviceProfile` di terminal, `weightSource` per baris, void bersama struk / `POST /pos/voids` / kejadian sinkron `VOID` & `DRAWER`, `products.soldByWeight`, `PosContextDto.weighed`.
- Web `features/pos/devices/`: `web-devices.ts` (WebUSB/WebSerial), `printer.ts`, `use-devices.tsx` (cetak sesuai profil, laci, fallback browser), `simulator.ts` + `SimulatorPanel` (printer/laci, timbangan, EDC), `scale.tsx` (panel Timbang), `camera.tsx` (BarcodeDetector), `feedback.ts` (bunyi), `display-feed.ts` + `/pos/display` (BroadcastChannel / polling), `display-pair.tsx` (QR).
- Kedua register (online & offline): void, timbang, barcode timbang, kamera, EDC, laci, layar pelanggan. Retur › Tanpa struk (online), Toko › Laporan toko › **Kontrol kasir** (+ rincian), strip dashboard "Kasir ditandai", form Pengaturan › Kasir toko (semua kunci `pos`, termasuk M7a/M7b yang sebelumnya belum punya form).
- Python `seed-pos --days N` (`vantor_data/pos/history.py`): hari lampau lewat sinkron bertanda tangan, dengan void, batal keranjang, berat manual/scale/label, buka laci, satu kasir mencurigakan; run biasa `seed-pos` menambah satu batal keranjang + satu retur tanpa struk hari ini.

## Penyimpangan dari spec / rencana
- **Layar terpisah memakai polling** (`GET /pos/display/current?since=`, 700 ms) bukan SSE: lebih sederhana di balik proxy Next dan cukup untuk satu layar per terminal. Snapshot di memori API (satu instance; restart = tunggu kiriman berikutnya).
- **Retur tanpa struk tidak ada di riwayat `--days`**: hanya online & hanya hari ini (POS-R27), jadi dibuat oleh run `seed-pos` biasa.
- `ReceiptDoc` baru untuk struk & retur; laporan sesi dan Z masih HTML lama (TD-41).
- Kunci Pengaturan dibuat datar di `pos` (`noReceiptMax`, `weighed*`, `control*`) bukan objek bersarang.
- Hitungan void di laporan kontrol tidak memasukkan baris CART (dihitung terpisah sebagai "batal keranjang"); ambang VOIDS memakai void baris/qty per sesi.
- `seed-pos --days` menutup sesi lama yang masih terbuka di toko itu (sama seperti mode lain) — tanpa itu setiap sesi lampau bentrok (SESSION_CLASH).

## Bug yang ditemukan saat verifikasi
- E2E: label timbang tes salah panjang (nilai 6 digit untuk awalan 1 + PLU 5) — kode benar, tes diperbaiki.
- E2E: F10 ditekan sebelum baris hasil scan masuk → tunggu total dulu.
- Run pertama `seed-pos --days` membuat 12 SESSION_CLASH karena sesi kasir.bks lain masih terbuka; diselesaikan dengan catatan, kode kini menutup sisa sesi dulu.

## Utang teknis
- TD-41: laporan sesi & Z ke `ReceiptDoc` (cetak ESC/POS untuk keduanya).
- TD-42: layar pelanggan terpisah tidak ikut saat register offline (spec: online saja) — register offline hanya mendukung monitor kedua.
- TD-43: snapshot layar di memori — bila API lebih dari satu instance, pindah ke Postgres LISTEN/NOTIFY atau Redis.
- TD-44: driver EDC nyata (hanya simulator) dan uji WebUSB/WebSerial di perangkat fisik.
