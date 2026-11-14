# ADR-029: Perangkat kasir — profil, ReceiptDoc/ESC-POS, layar pelanggan, barcode timbang, void & kontrol

**Status:** Accepted (2026-11-14) · **Feature:** m7c-pos-devices · **Author:** 10x-Team (Architect + Senior Engineer + Security) · **Rincian dari:** ADR-027

## Context
ADR-027 menetapkan antarmuka perangkat di web dan simulator. M7c mengisinya (pemilik: Q1 C, Q2 C, Q3 B, Q4 A) dan menambah kontrol kecurangan kasir.

## Decision
1. **Profil perangkat per terminal di server** (`device_profile` JSON) memilih implementasi; pemasangan alat fisik (izin WebUSB/WebSerial) tinggal di browser PC itu.
2. **ReceiptDoc di `pos-core`**: daftar blok (teks rata kiri/kanan/tengah, dua kolom, garis, tebal/besar, QR, potong). Satu builder untuk struk, retur, laporan sesi, Z. Renderer HTML (React) dan ESC/POS (byte, `GS ( k` QR, `GS V` potong, `ESC p` laci) — pure, diuji unit.
3. **Layar pelanggan**: monitor kedua lewat `BroadcastChannel('vantor-pos:<terminal>')` (lokal, offline); perangkat terpisah lewat kode pasang sekali pakai → token layar (sha256, hanya-baca, 30 hari) dan SSE dari server yang menyimpan snapshot terakhir di memori + DB ringan. Register mengirim snapshot yang sama ke keduanya.
4. **Barcode timbang** diurai di `pos-core` (EAN-13 awalan dari Pengaturan, PLU = barcode produk terdaftar, berat/harga tertanam, digit kontrol wajib) — sama di online & offline.
5. **Void** dicatat di register dan dikirim bersama struk (`voids[]`) atau sendiri (`POST /pos/voids`, event offline `VOID`); tabel `pos.voids` append-only.
6. **Retur tanpa struk** memakai alur retur yang ada dengan `saleId = null`: harga dari minimum harga bersih 30 hari, HPP rata-rata saat itu, batas & PIN di server.
7. **Laporan kontrol** dihitung saat diminta dari struk, void, retur, override, berat manual, dan selisih laci; ambang di Pengaturan `pos.control`.

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Agen desktop lokal untuk printer/timbangan | Semua merek | Instalasi per PC | ADR-027: WebUSB/WebSerial cukup di Chrome |
| Layar pelanggan lewat WebSocket untuk monitor kedua juga | Satu jalur | Mati saat offline | Q1 C: lokal untuk monitor, server untuk perangkat terpisah |
| Void hanya di log browser | Sederhana | Bisa dihapus kasir | Harus sampai server (Q3 B) |

## Consequences
- (+) Semua perangkat bisa didemokan & diuji tanpa alat (simulator); cetakan konsisten.
- (−) ESC/POS antar-merek bisa berbeda (codepage, QR) — profil menyediakan opsi; adaptor EDC asli tetap parking lot.
- Risiko: token layar bocor hanya membuka tampilan keranjang terminal itu (tanpa data pelanggan grosir); dicabut bersama terminal.
