# Spec: M9a — Kantor 3D (pixel + 3D, Replay & Live)

**Tanggal:** 2026-11-15 · **Status:** Desain disetujui pemilik (3 bagian + contoh visual) · **Feature slug:** `m9a-office-3d` · **Rilis:** v0.10.0 (± 3–4 minggu), sesudah M8 v0.9.0
**Keputusan brainstorm:** Q1 **A** milestone berikutnya = AI Office 3D; Q2 **C** showcase dulu, klik ruangan = tautan ke modul, panel kerja di 3D menyusul; Q3 gaya **pixel + 3D** (render HD default, tekstur pixel, mode Halus/Retro), karakter per peran dengan papan nama, HUD game menyatu, kantor besar dengan fasilitas; Q4 **C** narasi template + tanya-jawab LLM (tanya-jawab di M9b); Q5 **B** Replay + Live (SSE); Q6 **A** route `/office` di apps/web sebagai ruang kerja "Kantor 3D"; Q7 **B** dua rilis — M9a (ini) lalu M9b (tanya-jawab AI, v0.10.1).
**Dasar:** `docs/foundation/11-ai-office-3d.md`, ROADMAP M9, ADR-031 (schema `analytics`), ADR-032 (ruang kerja), ADR-033 (Kantor 3D), ADR-034 (aliran event Live).
**Visual:** artifact *Kantor Pixel 3D Vantor* (`claude.ai/artifact/FiurtJs3PBQHixVQZXdKLk`, versi 3) — tata letak, 10 peran, HUD, mode HD/Halus/Retro. Contoh yang ditolak: voxel/efek pixel (A/C), pixel 2D top-down.

## Scope
| # | Fitur |
|---|---|
| O1 | **Ruang kerja "Kantor 3D"**: kartu baru di `/start`, route `/office`, izin `office.view` (Direktur, Manajer Ops, Manajer Keuangan, Manajer Penjualan, Admin). Pustaka 3D (React Three Fiber + drei) dimuat dinamis hanya di `/office` |
| O2 | **Tata letak sebagai data** (`contracts/office`): area gudang (rak A barang laku, B isi trip, C dekat kedaluwarsa), halaman armada + dock, toko (TK-CBT/BKS/TMB dipilih), ruang Direktur, Purchasing, Keuangan, gedung kantor pusat (lobi, ruang kerja terbuka, ruang rapat, pantry, musholla, lounge, ruang server). Zona ↔ entitas nyata: gudang GD-CKR, toko pilihan, trip dari DC |
| O3 | **10 peran** di contracts: Direktur, Purchasing, Keuangan, Kasir, Staf Gudang, Sopir, Salesman, Manajer Ops, Admin Penjualan, Admin Sistem — label, warna, seragam/atribut, deskripsi tugas, modul tujuan (+ izin halaman tujuan). Karakter & perabot dari bentuk dasar lewat kode (tanpa file 3D) |
| O4 | **Pemutar event**: satu tipe `OfficeEvent` (`STORE_SALES_HOUR`, `GR_POSTED`, `TRIP_DEPARTED`, `TRIP_RETURNED`, `PO_SUBMITTED`, `PO_APPROVED`, `STOCK_BELOW_MIN`, `SESSION_CLOSED`, `DEPOSIT_RECEIVED`, `SO_CREATED`, `KPI_SNAPSHOT`) → mesin keadaan per peran (diam, jalan, bekerja, bawa barang, keluar gedung), truk, level rak, antrean kasir, kertas PO, lampu kritis. Rutinitas terjadwal non-data (rapat 09:00, Dzuhur, backup 15:00) agar kantor tetap hidup |
| O5 | **Replay**: mart dbt `mart_office_timeline` (per menit per hari: struk per jam per toko, GR, trip berangkat/pulang, PO dibuat/disetujui, stok di bawah minimum, sesi ditutup, setoran, SO) + `GET /office/replay?date=&storeId=` (baca schema `analytics`, `refreshedAt`). Kontrol: pilih tanggal (penanda hari penting: Lebaran, gajian, Natal), toko, ▶/⏸, ×60/×300/×900/×3600, geser jam 07:00–21:00, lompat ke kejadian berikutnya |
| O6 | **Live**: `GET /events/stream` (SSE) dari outbox setelah commit → `OfficeEvent`; saring perusahaan + akses cabang + izin; isi minimal (angka, nomor dokumen, kode cabang/toko — tanpa nama/data pelanggan); `Last-Event-ID` untuk sambung ulang; heartbeat 20 dtk; angka HUD awal dari endpoint ringkasan yang sudah ada |
| O7 | **HUD bergaya pixel** (React): jam + tanggal + mode; sumber daya (omzet, struk, antrean, PO, trip, stok kritis); misi hari ini (checklist + progress); Tim (10 peran + status) → kamera mengikuti + kartu peran (tugas, status sekarang, "Buka modul ›"); narator template; minimap; tombol kualitas HD/Halus/Retro; indikator koneksi Live |
| O8 | **Narator template** `narrate(event, ctx)` di contracts: kalimat bahasa Indonesia, prioritas (kritis > dokumen > rutinitas > struk), pembatas laju agar Replay ×3600 tetap terbaca |
| O9 | **Tampilan HP** (≤ 900 px): scene 4:3, jam/sumber daya/kontrol menempel di atas, Tim/misi/narator/minimap di panel bawah; kualitas default Halus |
| O10 | **Kualitas & aksesibilitas**: 60 fps laptop menengah (HD), instancing rak/kotak/lantai, bayangan statis sekali, ± 30 karakter; tanpa WebGL → mode ringkas (HUD + narator); `prefers-reduced-motion` → tanpa putar otomatis; semua kontrol bisa keyboard; papan nama berlabel |

## Aturan
- OF-R01: Kantor 3D hanya membaca — tidak ada endpoint tulis di modul `office`; "Buka modul" hanya navigasi, halaman tujuan memeriksa izinnya sendiri.
- OF-R02: SSE wajib sesi login + `office.view`; event dari cabang di luar akses pengguna tidak dikirim.
- OF-R03: event Live tidak membawa data pribadi (nama/alamat/telepon pelanggan, nama karyawan); cukup kode, nomor dokumen, angka.
- OF-R04: Replay dan Live memakai `OfficeEvent` yang sama; scene tidak tahu sumbernya.
- OF-R05: angka di HUD adalah ringkasan; angka resmi tetap di modul/Analitik (setiap jawaban replay membawa `refreshedAt`).
- OF-R06: rutinitas terjadwal (rapat, Dzuhur, backup) ditandai sebagai suasana, bukan data, dan tidak muncul sebagai misi yang "selesai" berdasarkan data.

## Data
Mart `analytics.mart_office_timeline` (company, tanggal, menit, jenis, cabang/toko, gudang, nomor dokumen, angka); tanpa tabel operasional baru. Izin baru `office.view` + grant seed. Konfigurasi tata letak & peran di `packages/contracts/src/office.ts`.

## Test
Unit: `narrate` + prioritas + pembatas laju; pemetaan outbox → `OfficeEvent`; pemutar event (urutan event → keadaan peran/rak/truk); peran ↔ modul ↔ izin. Integration: `/events/stream` (tanpa login 401, tanpa izin 403, filter cabang, event GR/trip/sesi tiba, `Last-Event-ID`), `/office/replay` (izin, tanggal tanpa data, `refreshedAt`). dbt: unik/tidak null + rekonsiliasi (struk per hari di timeline = `mart_sales_daily` saluran toko). E2E: kartu Kantor 3D di `/start` → `/office`, HUD terisi, Replay tanggal tertentu berjalan, klik peran → kartu → modul tujuan; pengguna tanpa izin tidak melihat kartu. Ukuran bundel halaman lain tidak naik (dicatat); fps dicatat di review.

## Di luar scope
Tanya-jawab AI (M9b), panel kerja/aksi di dalam 3D, demo publik tanpa login, suara/narasi audio, editor tata letak, multi-perusahaan di satu scene.
