# ADR-006: POS online-only di v1

**Status:** Superseded oleh ADR-025 (2026-11-12) · sebelumnya Accepted (2026-11-08)
**Date:** 2026-11-08
**Feature:** sinergi-erp-foundation
**Author:** 10x-Team (Architect + Senior Engineer)

## Context
Kasir toko harus cepat dan andal. Mode offline (transaksi tetap jalan saat internet putus) sangat bernilai, tapi menambah kompleksitas besar: database lokal, sinkronisasi, konflik stok, penomoran offline, dan keamanan data di perangkat.

## Decision
POS v1 adalah route `/pos` di web app Next.js yang **membutuhkan koneksi** ke API. Persiapan agar offline bisa ditambahkan nanti tanpa menulis ulang:
- Setiap transaksi punya **ID klien (UUID v7) + `Idempotency-Key`**, sehingga retry aman.
- Katalog produk & harga di-cache di klien (TanStack Query, refresh berkala) untuk scan cepat.
- Indikator koneksi jelas dan transaksi yang gagal kirim bisa dikirim ulang tanpa duplikasi.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Offline-first penuh (IndexedDB + sync queue) | Toko tetap jualan saat internet mati | Kompleks: konflik stok, penomoran, rekonsiliasi | Menunda M7 berminggu-minggu. Kebutuhan nyata belum terbukti (lihat pertanyaan POS #1) |
| Aplikasi desktop (Electron/Tauri) | Akses printer/hardware penuh | Distribusi & update rumit | Print browser sudah cukup untuk thermal |

## Consequences
### Positive
- M7 tetap realistis. Logika harga/stok hanya ada di server (satu sumber kebenaran).

### Negative
- Toko berhenti bertransaksi di sistem saat internet putus (fallback: nota manual lalu input belakangan).

### Risks
- Internet toko tidak stabil. **Mitigasi:** modem cadangan, dan jika terbukti sering putus, offline mode jadi prioritas pertama setelah v1 (sudah ada di parking lot).

## Dependencies
- ADR-002. Akan di-supersede oleh ADR baru jika offline mode dibangun.
