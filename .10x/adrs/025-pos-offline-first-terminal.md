# ADR-025: Terminal POS offline-first (menggantikan ADR-006)

**Status:** Accepted (2026-11-12) · **Feature:** m7-pos · **Author:** 10x-Team (Architect + Staff Engineer + Security) · **Supersedes:** ADR-006

## Context
ADR-006 memutuskan POS v1 online-only. Pemilik memilih (Q1 C) offline penuh: transaksi, hari terminal, sesi laci, retur dengan struk, dan PIN atasan tetap jalan tanpa internet. M6 (ADR-023) sudah membuktikan pola antrean idempoten di browser. Pemilik juga memilih rilis bertahap (Q8 B): kasir online dulu (M7a), offline di M7b.

## Decision
1. **Server tetap sumber kebenaran.** Harga, stok, jurnal, dan nomor resmi ditentukan server saat data diterima. Terminal hanya menyimpan salinan untuk bekerja dan antrean untuk dikirim.
2. **Sejak M7a semua tulisan membawa `client_id`** (UUID v7 dibuat terminal) dan `terminal_id`; server idempoten per `client_id` (tabel `pos.client_ops`, pola ADR-023). Ini membuat M7b tidak perlu mengubah API tulis.
3. **Terminal terdaftar** (`pos.terminals.activated_at`, token perangkat dari kode aktivasi sekali pakai); data offline terikat ke perangkat itu dan dihapus saat dicabut.
4. **Nomor struk offline (M7b):** server memberi tiap terminal rentang cadangan (mis. `TK-BKS-K1-000501..001000`); struk offline memakai nomor dari rentang itu dan tetap jadi nomor resminya — tidak ada penomoran ulang.
5. **Hari & sesi offline (M7b):** dibuat dengan ID dari terminal; uang dihitung di terminal; server menerima urutan kejadian (buka → struk → tutup) dan memposting jurnal saat sesi tertutup diterima.
6. **PIN offline (M7b):** terminal menyimpan hash argon2 PIN Kepala Toko toko itu, berumur ≤ 7 hari; verifikasi lokal tercatat sebagai override `offline` dan diaudit ulang di server.
7. **Yang tetap wajib online:** bon (cek kredit), retur tanpa struk, setoran toko, pencairan, aktivasi terminal.
8. **Konflik** (voucher terpakai ganda, PIN kedaluwarsa, sesi bentrok) tidak membatalkan transaksi yang sudah terjadi; dicatat dan masuk daftar **Perlu dicek** Kepala Toko. Tanggal posting = tanggal transaksi asli; periode tertutup → ADR-018.

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Tetap online-only (ADR-006) | Paling sederhana | Toko berhenti saat internet putus | Pemilik memilih C |
| Antrean struk saja (Q1 B) | Lebih ringan | Shift & retur berhenti saat putus lama | Pemilik memilih C |
| Database lokal penuh dengan replikasi dua arah (mis. CouchDB/RxDB) | Sinkron generik | Logika bisnis terduplikasi di klien, konflik stok/uang sulit | Server tetap satu-satunya pemilik aturan |

## Consequences
- (+) Kasir tidak berhenti saat internet putus; M7a sudah memakai kontrak tulis yang siap offline.
- (−) Rekonsiliasi kejadian offline lebih rumit; daftar "Perlu dicek" menjadi pekerjaan Kepala Toko.
- Risiko: data pelanggan & hash PIN di perangkat — mitigasi: terminal terdaftar, umur hash pendek, hapus saat dicabut.
