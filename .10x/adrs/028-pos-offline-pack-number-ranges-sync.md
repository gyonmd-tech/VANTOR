# ADR-028: Paket offline, jatah nomor, dan sinkron register POS

**Status:** Accepted (2026-11-13) · **Feature:** m7b-pos-offline · **Author:** 10x-Team (Architect + Staff Engineer + Security) · **Rincian dari:** ADR-025

## Context
ADR-025 menetapkan register offline-first dengan server sebagai sumber kebenaran. M7a sudah mengirim `clientId` di setiap tulisan. M7b harus menjalankan harga, promo, hari, sesi, retur, dan PIN tanpa internet (pemilik: Q1 B, Q2 C, Q3 C, Q4 C, Q5 B) tanpa menduplikasi aturan bisnis di dua tempat.

## Decision
1. **Aturan perhitungan dipindah ke paket bersama `@vantor/pos-core`** (murni, hanya `domain-kit`): harga bersih, mesin promo ADR-021, total struk & PPN, pelunasan, otoritas diskon, retur, laci. API dan register mengimpor kode yang sama; `core/pricing/domain/promo.ts` menjadi re-export.
2. **Paket offline** (`GET /pos/offline-pack`, hanya perangkat aktif): versi = hash isi, berlaku 24 jam. Server menyimpan isi harga/promo setiap versi (`pos.offline_packs`) agar struk offline dihitung ulang dengan versi yang sama (Q1 B). Paket berisi hash argon2 PIN pengguna toko itu (kasir & Kepala Toko), bukan password.
3. **Jatah nomor** (`pos.number_ranges`): blok 500 nomor per terminal, prefiks kode terminal; nomor offline langsung resmi; blok baru diminta saat sisa ≤ 20 %.
4. **Sinkron lewat satu endpoint `POST /pos/sync`** yang memanggil layanan tulis yang sama dengan rute online (buka/tutup hari & sesi, struk, retur, uang laci), dengan tambahan `occurredAt`, `packId`, `docNo` (dari jatah). Idempotensi tetap per `clientId` unik (tanpa tabel antrean server). Urutan dijaga terminal; server menolak kejadian yang induknya belum ada dengan kode yang bisa diulang. Kejadian yang tidak bisa diterima sama sekali (mis. periode tertutup) disimpan utuh sebagai Perlu dicek `REJECTED` agar antrean tidak macet.
   - *Revisi implementasi (2026-11-13):* satu endpoint, bukan rute masing-masing, karena kejadian offline bisa milik kasir lain (serah-terima dengan PIN) sementara cookie login milik satu orang.
7. **Bukti PIN offline:** paket berisi, per pengguna toko, salt & parameter argon2 PIN-nya dan **kunci tanda tangan acak yang dienkripsi (AES-GCM) dengan keluaran argon2(PIN)** — keluaran yang sama yang tersimpan di hash PIN server. Terminal membuka kunci itu dengan PIN yang diketik (berhasil = PIN benar, jadi hash PIN tidak disimpan di perangkat) lalu menandatangani setiap kejadian (HMAC-SHA256) atas nama kasir; override offline ditandatangani kunci penyetuju. Server memeriksa tanda tangan dengan kunci paket itu, sehingga kasir yang sedang login tidak bisa memalsukan kejadian atas nama kasir atau Kepala Toko lain.
5. **Penerimaan struk offline:** server menghitung ulang dengan versi paket; angka terminal selalu disimpan; ketidakcocokan → `pos.sync_issues` (Perlu dicek). Tidak ada pembatalan otomatis (ADR-025 §8).
6. **Browser:** IndexedDB untuk paket/antrean/struk lokal; service worker dengan scope `/pos` menyimpan shell register & aset statis; argon2 lewat WebAssembly (`hash-wasm`).

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Server menghitung ulang dan menimpa angka struk | Satu angka resmi | Beda dengan uang yang diterima & struk tercetak | Pemilik memilih B |
| Logika harga ditulis ulang di web | Tanpa paket baru | Dua implementasi bisa berbeda | Satu kode untuk keduanya |
| Tabel `client_ops` server untuk antrean | Pola M6 | Duplikat dengan `client_id` unik per entitas | Tidak perlu (M7a) |
| Penomoran ulang struk offline saat sinkron | Urutan rapi | Nomor di struk kertas tidak cocok | ADR-025 §4 |

## Consequences
- (+) Total offline dan online identik; angka kas di laci selalu cocok dengan struk.
- (+) API tulis M7a dipakai ulang; tidak ada jalur sinkron terpisah.
- (−) Paket baru di monorepo dan pemindahan kode promo; service worker perlu dijaga saat build Next.js berubah.
- Risiko: hash PIN di perangkat — mitigasi: hanya toko itu, ≤ 24 jam, hapus saat dicabut, override offline diaudit ulang.
