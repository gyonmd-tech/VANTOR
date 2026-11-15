# ADR-033: Kantor 3D — R3F di apps/web, tata letak sebagai data, satu pemutar event

**Status:** Accepted (2026-11-15) · **Feature:** m9a-office-3d · **Author:** 10x-Team (Architect + Product + Designer + Security)

## Context
M9 (ROADMAP) menampilkan perusahaan sebagai kantor 3D yang digerakkan data. Pemilik memilih gaya pixel + 3D dengan karakter per peran dan HUD game (Q3), showcase dulu dengan klik ruangan ke modul (Q2), Replay + Live (Q5), di dalam aplikasi web sebagai ruang kerja (Q6). Kantor harus jalan 60 fps di laptop menengah dan tidak memperberat halaman ERP lain.

## Decision
1. **Route `/office` di `apps/web`**, ruang kerja "Kantor 3D" (ADR-032) dengan izin `office.view`. React Three Fiber + drei dimuat lewat `next/dynamic` (`ssr: false`) hanya di halaman ini.
2. **Tata letak & peran sebagai data** di `packages/contracts/src/office.ts`: ruangan (posisi, ukuran, lantai, dinding), perabot, zona ↔ entitas (gudang, toko, rak A/B/C ↔ kelompok produk), 10 peran (warna, seragam, modul tujuan + izinnya). Scene dibangun dari data ini; menambah ruangan tidak menyentuh kode render.
3. **Aset dari bentuk dasar lewat kode** (kotak, silinder) + tekstur pixel kecil (`CanvasTexture`, `NearestFilter`). Tidak ada file glTF di M9a. Render HD default (resolusi penuh + antialias + bayangan lembut), mode Halus (1,6×) & Retro (3×, `image-rendering: pixelated`).
4. **Satu pemutar event**: Replay dan Live menghasilkan `OfficeEvent` (contracts) → `OfficePlayer` (store Zustand) → mesin keadaan per peran/truk/rak/antrean. Jam scene milik pemutar (Live = jam nyata; Replay = jam dipercepat). Narator & misi membaca jam scene.
5. **HUD = React DOM di atas canvas** (bukan teks di 3D): tajam, bisa keyboard & screen reader. Papan nama diproyeksikan dari posisi 3D tiap frame.
6. **Mode ringkas tanpa WebGL**: HUD + narator + angka tetap tampil bila WebGL gagal.
7. **Modul API `office`** hanya membaca (schema `analytics` untuk replay; facade ringkasan yang sudah ada untuk angka awal); tidak ada endpoint tulis.

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Aplikasi terpisah `apps/office-3d` | Bundel terpisah total | Dua aplikasi dirawat/di-deploy, login lintas aplikasi | Q6 A; dynamic import cukup memisahkan bundel |
| three.js polos | Lebih sedikit lapisan | State & komponen React tercampur imperatif | R3F menyatu dengan HUD React & store |
| Model glTF/Blender | Lebih detail | Butuh pembuat aset, berat | Gaya disetujui = bentuk dasar + tekstur pixel |
| Pixel art 2D / voxel | Lebih sederhana | Ditolak pemilik di contoh visual | Q3 |
| Teks HUD di dalam 3D | Satu kanvas | Buram saat diperkecil, tidak aksesibel | DOM overlay |

## Consequences
**Positif:** satu sumber data tata letak & peran; Replay/Live tidak menduplikasi logika animasi; halaman ERP lain tidak ikut memuat 3D.
**Negatif:** ukuran bundel `/office` besar (three + R3F ± 600 kB gz) — dimuat sekali lalu di-cache.
**Risiko:** performa di laptop lemah (mitigasi: instancing, mode Halus/Retro, batas ± 30 karakter); kesesuaian angka HUD vs modul (OF-R05, `refreshedAt`).

## Dependencies
ADR-031 (schema `analytics`), ADR-032 (ruang kerja), ADR-034 (aliran event Live). Membatasi: peran/ruangan baru wajib ditambahkan di `contracts/office.ts`.
