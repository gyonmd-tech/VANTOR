# Spec: Sinergi ERP — Desain Fondasi

**Tanggal:** 2026-11-08 · **Status:** Menunggu review pemilik project · **Feature slug:** `sinergi-erp-foundation`

## Ringkasan keputusan brainstorming
| Pertanyaan | Keputusan |
|---|---|
| Studi kasus | Distributor yang membeli dari pabrik, menjual lewat 3 toko retail (kasir) + grosir (sales & pengiriman): PT Sumber Makmur Distribusi |
| Divisi yang dilayani | Purchasing, Gudang, Sales grosir, Kasir toko, Distribusi, Accounting/Finance, Manajemen |
| Stack | Next.js + NestJS + PostgreSQL (TypeScript monorepo) + Python untuk data |
| Showcase | Data dummy 12 bulan dari simulator + AI Office 3D (M9) |
| Dokumentasi | Dokumen dasar + dokumen hidup + spek modul + perpustakaan kasus (lihat `docs/00-panduan-dokumentasi.md`) |

## Isi desain (sumber kebenaran)
Spec ini sengaja tidak menyalin isi dokumen agar tidak ada dua versi. Desain lengkapnya ada di:
1. Visi & scope: `docs/foundation/01-visi-produk.md`
2. Studi kasus & parameter: `docs/foundation/02-studi-kasus-perusahaan.md`
3. Modul & fitur v1: `docs/foundation/03-katalog-modul.md`
4. Alur, status dokumen, posting: `docs/foundation/04-alur-bisnis.md`
5. Arsitektur: `docs/foundation/05-arsitektur-sistem.md` + ADR-001..007
6. Model data: `docs/foundation/06-model-data.md`
7. Standar, keamanan, testing: `docs/foundation/07`, `08`, `09`
8. Data platform & 3D: `docs/foundation/10`, `11`
9. Rencana: `docs/living/ROADMAP.md`

## Self-review (2026-11-08)
- Placeholder: tidak ada "TBD". Hal yang belum pasti ditulis sebagai *Pertanyaan Terbuka* di spek modul (dijawab pemilik project lewat riset kasus).
- Konsistensi: matriks posting (04 §7) cocok dengan COA (06 §5). Milestone di katalog (03) cocok dengan ROADMAP. Accounting sengaja M4 sebelum Sales M5 (alasan di 03 §2).
- Scope: terlalu besar untuk satu rencana implementasi, sehingga dipecah per milestone. Hanya M0 yang dirinci sekarang. M1+ dirinci saat spek modulnya `Ready`.
- Ambiguitas yang diputuskan eksplisit: jurnal POS diringkas per shift; stok keluar grosir saat trip berangkat; moving average per perusahaan (bukan per gudang); POS online-only di v1.

## Gate
Implementasi M0 dimulai setelah pemilik project menyetujui spec ini. Setelah disetujui, status ADR menjadi Accepted.
