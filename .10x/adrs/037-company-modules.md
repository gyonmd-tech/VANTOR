# ADR-037: Modul bisa dinyalakan/dimatikan per perusahaan — izin efektif = izin peran ∩ modul aktif

**Status:** Accepted
**Date:** 2026-11-17
**Feature:** m10-hrd
**Author:** 10x-Team (Architect + Staff Engineer)

## Context
Vantor ditawarkan ke banyak jenis usaha (arah produk 2026-11-16): perusahaan jasa tidak butuh Gudang, toko kecil tidak butuh Distribusi. Prinsipnya modul bisa dinyalakan/dimatikan per perusahaan, tetapi sampai v0.10.2 semua modul selalu aktif. HRD (M10) adalah modul baru pertama dan butuh mekanisme ini. Ruang kerja, menu, `/start`, alat Asisten AI, peran Kantor 3D, dan setiap endpoint sudah diputuskan dari **izin** pengguna.

## Decision
1. **Daftar modul di contracts** (`MODULES`): id, nama, ruang kerja, awalan kunci izin yang dimilikinya (mis. `hr.`, `inventory.`), dan modul yang dibutuhkannya (Kasir → Gudang, Toko → Kasir, Distribusi → Penjualan, …). Platform (`core.*`, Administrasi, profil) bukan modul dan selalu aktif.
2. **Tabel `core.company_modules`** (company_id, module, enabled, changed_at, changed_by); baris tidak ada = aktif (perusahaan lama tidak berubah). Diubah lewat **Administrasi › Modul** (izin `core.module.manage`, Admin), teraudit.
3. **Izin efektif** dihitung saat sesi di-resolve (`SessionService.resolve`): izin peran dikurangi izin milik modul nonaktif. Semua yang membaca `actor.permissions` (AuthGuard, `RequirePermission`, registri alat Asisten AI, ruang kerja di web dari `/auth/me`) otomatis mengikuti; tidak ada pemeriksaan "modul aktif?" yang tersebar.
4. Mematikan modul yang dibutuhkan modul aktif lain ditolak (409) dengan pesan yang menyebut modul itu. Data tidak dihapus; menyalakan lagi memulihkan semuanya.
5. Worker latar belakang (outbox handler, retensi) tetap berjalan untuk data yang ada; handler yang menulis ke modul nonaktif melewatinya.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Pemeriksaan `isModuleEnabled()` di tiap controller/halaman | Eksplisit | Tersebar di ratusan tempat, mudah lupa → bocor | Izin sudah jadi satu-satunya gerbang |
| Saklar lewat `.env` per instalasi | Sederhana | Pemilik usaha tidak bisa mengatur; satu server satu kombinasi | Q5 pemilik: diatur dari Administrasi |
| Hapus izin dari peran saat modul dimatikan | Tidak perlu hitung ulang | Merusak konfigurasi peran; menyalakan lagi tidak memulihkan | Data & konfigurasi harus utuh |

## Consequences
### Positive
- Satu titik keputusan; modul baru (aftersales, marketing, …) cukup mendaftar di `MODULES`.
- Ruang kerja/menu/AI/Kantor 3D konsisten tanpa kode khusus.
### Negative
- Kunci izin harus berawalan modul secara disiplin (izin tanpa modul = platform).
- Sesi aktif baru melihat perubahan modul saat permintaan berikutnya (resolve per request) — tidak perlu login ulang.
### Risks
- Salah memetakan awalan izin → modul tak bisa dimatikan sepenuhnya: uji unit atas `MODULES` (setiap izin terdaftar tepat satu pemilik atau platform).

## Dependencies
- ADR-032 (ruang kerja dari izin), ADR-035 (alat Asisten AI tersaring izin), ADR-033 (peran Kantor 3D dari izin).
