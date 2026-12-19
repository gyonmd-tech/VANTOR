# Vantor ERP

> ERP modular untuk perusahaan **distributor** yang membeli dari pabrik lalu menjual lewat **toko retail (kasir)** dan **grosir (sales + pengiriman)**.
> Codename: **Vantor**. Studi kasus: **PT Sumber Makmur Distribusi** (fiktif).

**Status:** v0.12.4 — 24 rilis. Modul yang sudah berjalan: Administrasi, Master Data & Data Hub, Inventory, Purchasing, Accounting, Sales Grosir + Piutang, Distribusi, POS Kasir (offline), Analitik & Forecast, Kantor 3D, Asisten AI, HRD & Absensi, Penggajian (PPh 21, BPJS, THR, 1721-A1).
**Sedang dikerjakan:** HRD-3 Rekrutmen (v0.13.0). Lihat [CHANGELOG](CHANGELOG.md) dan [ROADMAP](docs/living/ROADMAP.md).

![Kantor 3D Vantor](docs/portfolio/screenshots/01-office-3d.png)

| | |
|---|---|
| ![Laba rugi](docs/portfolio/screenshots/03-accounting.png) | ![Analitik toko](docs/portfolio/screenshots/02-analytics-store.png) |
| ![HRD](docs/portfolio/screenshots/05-hrd.png) | ![Trip pengiriman](docs/portfolio/screenshots/08-delivery-trips.png) |

### In English

Vantor is a modular ERP for small-to-mid distributors in Indonesia: purchasing, warehouse (stock ledger, batches, expiry), wholesale sales & receivables, delivery trips with an offline driver app, an offline-first POS with browser-based hardware drivers (ESC/POS printers, scales, EDC), automatic double-entry accounting via a transactional outbox, HR & payroll compliant with Indonesian tax rules (PPh 21 TER, BPJS, 1721-A1, Coretax), a dbt analytics platform with demand forecasting, a 3D office replay, and a permission-aware AI assistant.

Built as a modular monolith — Next.js + NestJS + Prisma + PostgreSQL (schema per module), with a Python data platform — and documented through 41 architecture decision records. ~104k lines of TypeScript, 163 database models, unit/integration tests against real PostgreSQL, 38 Playwright E2E specs, and CI that enforces module boundaries. All data is simulated.

Portfolio case study: [docs/portfolio/vantor-case-study.md](docs/portfolio/vantor-case-study.md).

---

## Mulai baca dari sini

Kalau baru pertama kali membuka project ini, baca dengan urutan berikut (sekitar 45 menit):

| # | Dokumen | Isinya | Waktu |
|---|---|---|---|
| 1 | [Visi Produk](docs/foundation/01-visi-produk.md) | Masalah yang diselesaikan, tujuan, batasan, prinsip | 5 mnt |
| 2 | [Studi Kasus Perusahaan](docs/foundation/02-studi-kasus-perusahaan.md) | PT Sumber Makmur Distribusi: struktur, lokasi, peran, angka | 7 mnt |
| 3 | [Katalog Modul](docs/foundation/03-katalog-modul.md) | Modul apa saja, isi v1-nya, dan ketergantungannya | 7 mnt |
| 4 | [Alur Bisnis](docs/foundation/04-alur-bisnis.md) | Alur beli, jual grosir, kasir, transfer, opname, beserta status dokumennya | 10 mnt |
| 5 | [Arsitektur Sistem](docs/foundation/05-arsitektur-sistem.md) | Stack, struktur repo, batas modul, event, alur data | 8 mnt |
| 6 | [ROADMAP](docs/living/ROADMAP.md) | Milestone M0–M9 dan status terkini | 3 mnt |

Dokumen lain dibaca **saat dibutuhkan** (lihat peta di bawah).

## Peta dokumen

```
README.md                         ← kamu di sini
CHANGELOG.md                      ← riwayat perubahan per rilis/milestone
docs/
├── 00-panduan-dokumentasi.md     ← ATURAN MAIN: jenis dokumen, kapan diupdate, alur kerja
├── foundation/                   ← DOKUMEN DASAR (jarang berubah, berubah lewat ADR)
│   ├── 01-visi-produk.md
│   ├── 02-studi-kasus-perusahaan.md
│   ├── 03-katalog-modul.md
│   ├── 04-alur-bisnis.md
│   ├── 05-arsitektur-sistem.md
│   ├── 06-model-data.md
│   ├── 07-standar-engineering.md
│   ├── 08-keamanan-dan-akses.md
│   ├── 09-strategi-testing.md
│   ├── 10-platform-data-python.md
│   └── 11-ai-office-3d.md
├── living/                       ← DOKUMEN HIDUP (diupdate terus)
│   ├── ROADMAP.md
│   ├── jurnal-kerja.md
│   ├── risk-register.md
│   ├── parking-lot.md
│   └── glosarium.md
├── modules/                      ← SPEK PER MODUL (diperdalam dari studi kasus)
│   ├── _template-spek-modul.md
│   ├── core.md · inventory.md · purchasing.md · sales.md
│   └── pos.md · distribution.md · accounting.md
└── cases/                        ← PERPUSTAKAAN KASUS (hasil risetmu di lapangan)
    ├── README.md
    └── _template-kasus.md
.10x/                             ← memori tim (keputusan per role, ADR, spec, status)
```

## Stack singkat

| Lapisan | Teknologi |
|---|---|
| Web app (back-office + kasir) | **Next.js** (App Router), TypeScript, Tailwind, shadcn/ui, TanStack Query/Table |
| API / logika bisnis | **NestJS** (modular monolith), Prisma, Zod |
| Database | **PostgreSQL** (satu schema per modul) |
| Data & simulasi | **Python** (uv, Polars, dbt, Faker), notebook Jupyter |
| Visualisasi 3D | **React Three Fiber** (AI Office, tahap M9) |
| Monorepo | pnpm workspaces + Turborepo |

Alasan pemilihan ada di [ADR](.10x/adrs/).

## Menjalankan secara lokal

Prasyarat: Node.js 26 LTS (minimal 22.12), pnpm, [uv](https://docs.astral.sh/uv/), PostgreSQL 16 (native atau lewat `infra/docker-compose.yml`), Google Chrome untuk E2E.

```bash
pnpm install
```

```bash
cp .env.example .env
```

Isi semua nilai `change-me` di `.env`, lalu buat role dan database (meminta password superuser `postgres`):

```powershell
powershell -ExecutionPolicy Bypass -File infra\db\setup-local.ps1
```

```bash
pnpm --filter "./packages/*" build
```

```bash
pnpm db:migrate
```

```bash
pnpm db:seed
```

```bash
pnpm dev
```

Buka http://localhost:3000 dan masuk dengan `SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD` dari `.env`.

`pnpm db:seed` juga mengisi data demo HRD & Absensi: departemen, jabatan, ±50 karyawan (data pribadi palsu dan tersegel), shift, libur, jadwal terbit, tap absen 60 hari, satu mesin absensi, jenis cuti, dan beberapa pengajuan. Setiap bagian dilewati kalau datanya sudah ada, jadi aman dijalankan ulang (`pnpm --filter @vantor/api db:seed:hr` untuk bagian HR saja).

Isi data dummy (800 produk, 300 pelanggan, harga) lewat Data Hub — API harus sedang berjalan:

```bash
cd services/data && uv run seed-master
```

Lalu stok awal (gudang pusat dengan batch & ED, 3 toko) dan min/max — jalankan sekali:

```bash
cd services/data && uv run seed-stock
```

### Perangkat kasir (M7c)

Setiap terminal punya profil perangkat di **Toko › Terminal & pembayaran** (ubah terminal → bagian Perangkat): printer (browser, browser senyap/kiosk, ESC/POS USB atau serial, simulator), layar pelanggan (monitor kedua atau tablet terpisah lewat QR), timbangan (serial atau simulator), EDC (simulator). Pilih **Simulator** untuk mencoba tanpa perangkat: panel "Simulator perangkat" di kasir menampilkan struk yang tercetak, laci, berat timbangan, dan tombol Setujui/Tolak EDC.

Printer ESC/POS lewat USB/serial butuh Chrome atau Edge (WebUSB/WebSerial) dan izin sekali per perangkat ("Hubungkan printer"). Untuk cetak tanpa dialog dengan printer biasa (profil **Browser senyap (mode kiosk)**), jalankan Chrome dalam mode kiosk dengan printer bawaan Windows diset ke printer struk:

```powershell
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk --kiosk-printing http://localhost:3000/pos
```

Riwayat 14 hari untuk laporan Kontrol kasir (void, batal keranjang, berat manual, satu kasir ditandai):

```bash
cd services/data && uv run seed-pos --days 14
```

### Data setahun, Analitik & forecast (M8)

Simulasi bisnis 12 bulan berjalan di database terpisah `vantor_demo` (database dev tidak disentuh). API demo di port 4100 dengan jam simulasi aktif:

```bash
node apps/api/scripts/demo-db.mjs create
```

```bash
cd apps/api && node scripts/demo-db.mjs run npx prisma migrate deploy && node scripts/demo-db.mjs run npx tsx prisma/seed.ts
```

Jalankan `api-demo` (launch config), lalu simulasinya — sampai 12 bulan hingga kemarin (± 50 detik per hari simulasi, ± 5 jam untuk setahun; bisa dihentikan kapan saja dan dijalankan ulang, lanjut dari hari terakhir — sesi kasir yang tertinggal ditutup otomatis). Data demo saat ini: 19 Nov 2025 – 23 Jan 2026. `--profile small` = 30 hari, 1 toko:

```bash
cd services/data && uv run sim --api http://localhost:4100
```

Setelah simulasi, dbt membangun schema `analytics` otomatis. Manual / untuk database dev, lalu forecast & usulan min/max:

```bash
cd services/data && uv run analytics-dbt --db vantor_demo
```

Data yang ditulis sebelum perbaikan zona waktu (v0.9.0) tersimpan 7 jam lebih awal; untuk database seperti itu (run demo saat ini) tambahkan `--vars "{app_ts_fix_hours: 7}"`.

### Kantor 3D (M9a)

Menu **Kantor 3D** (`/office`, izin `office.scene.view`) memutar ulang sehari dari mart `analytics.mart_office_timeline` atau memantau langsung lewat `/api/v1/events/stream`. Data replay butuh dbt di database itu (`uv run analytics-dbt --db vantor_demo --vars "{app_ts_fix_hours: 7}"` untuk data demo saat ini). Demo: jalankan `api-demo` (4100), build web dengan `API_ORIGIN=http://localhost:4100 pnpm --filter @vantor/web build`, lalu `web-demo` (3200) → `http://localhost:3200/office`. E2E terhadap demo: `E2E_BASE_URL=http://localhost:3200 npx playwright test e2e/m9a-office.spec.ts`.

```bash
cd services/data && uv run forecast --db vantor_demo --api http://localhost:4100
```

Jam simulasi hanya berlaku untuk akun berizin `core.sim.clock` saat `SIMULATION_ENABLED=true` dan tidak pernah di produksi (ADR-030).

### Asisten AI (M9b)

Isi `AI_SETTINGS_KEY` di `.env` (string acak panjang; dipakai untuk mengenkripsi API key — jika diganti, key yang tersimpan harus diisi ulang). Lalu masuk sebagai Admin → **Administrasi › Asisten AI**: pilih Claude (API key Anthropic) atau layanan kompatibel OpenAI — mis. Gemini tier gratis: base URL `https://generativelanguage.googleapis.com/v1beta/openai`, model dari daftar Google AI Studio, key dari AI Studio; model lokal: `http://localhost:11434/v1`. **Uji koneksi** harus menyebut "model bisa memakai alat", lalu **Aktifkan** dan **Simpan**. Karyawan bertanya di `/assistant` atau lewat tombol **Tanya AI**.

Uji nyata dengan penyedia yang tersimpan (pertanyaan tercatat di log seperti biasa):

```bash
pnpm --filter @vantor/api build && node apps/api/scripts/assistant-trial.mjs trial.json
```

### Pemeriksaan

| Perintah | Isi |
|---|---|
| `pnpm typecheck` | Typecheck semua paket |
| `pnpm test` | Unit test (domain-kit, contracts, API) |
| `pnpm test:integration` | Integration test API terhadap database `vantor_test` |
| `pnpm test:e2e` | E2E Playwright (menyalakan API + web bila belum jalan) |
| `pnpm boundaries` | Cek batas antar modul (ADR-001) |
| `cd services/data && uv run pytest` | Test Python |
