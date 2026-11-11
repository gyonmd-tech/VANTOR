# ADR-023: Aksi sopir offline yang idempoten

**Status:** Accepted (2026-11-11) · **Feature:** m6-distribution · **Author:** 10x-Team (Architect + Staff Engineer + Security)

## Context
Pemilik memilih (Q5 C) bukti terima lengkap (foto, tanda tangan, nama, GPS) dan mode offline di `/driver`, serta (Q1 C) Dispatcher boleh mengonfirmasi atas nama sopir. Dua pihak bisa mengonfirmasi drop yang sama; HP bisa mengirim ulang aksi yang sama berkali-kali.

## Decision
1. Setiap aksi lapangan (konfirmasi drop, tagihan, biaya) membawa **`client_op_id` (UUID dari HP)**. Tabel `distribution.offline_ops (client_op_id PK, trip_id, user_id, kind, status APPLIED|CONFLICT, payload, result, occurred_at, received_at)`.
2. Server, satu transaksi: sisip op; bila `client_op_id` sudah ada dengan trip & user yang sama → kembalikan hasil tersimpan (idempoten); trip/user berbeda → 422 (tidak bisa memakai ID milik orang lain).
3. **Konflik bisnis** (drop sudah dikonfirmasi pihak lain, trip sudah SETTLED) → op disimpan `CONFLICT` beserta payload → daftar **Perlu dicek** Dispatcher; HP menerima 409 dan menandai aksi "ditolak server".
4. HP: antrean IndexedDB, kirim berurutan, backoff, kirim saat `online`; foto & tanda tangan dikompres sebelum disimpan. Berangkat & Tutup trip tidak masuk antrean (wajib online).
5. Waktu kejadian dari HP (`occurred_at`) disimpan untuk jejak; tanggal dokumen (faktur) = waktu server saat diterima, menghormati periode (ADR-018).

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Tanpa offline (Q5 B) | Sederhana | Sinyal hilang = sopir menunggu / Dispatcher mengetik ulang | Pemilik memilih C |
| Last-write-wins | Tanpa daftar konflik | Bisa membuat faktur ganda / menimpa koreksi Dispatcher | Stok & piutang tidak boleh ganda |
| Service worker penuh (background sync) | Kirim walau tab tertutup | Dukungan browser tidak merata, kompleks | Antrean di halaman cukup; PWA nanti |

## Consequences
- (+) Pengulangan aman; konflik terlihat, tidak hilang diam-diam.
- (−) Tabel ops tumbuh (pembersihan > 90 hari → parking lot); Dispatcher punya pekerjaan "perlu dicek".
