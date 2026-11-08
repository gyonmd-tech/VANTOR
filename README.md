# Sinergi ERP

> ERP modular untuk perusahaan **distributor** yang membeli dari pabrik lalu menjual lewat **toko retail (kasir)** dan **grosir (sales + pengiriman)**.
> Codename: **Sinergi**. Studi kasus: **PT Sumber Makmur Distribusi** (fiktif).

**Status:** Fase 0, dokumen fondasi selesai dan sedang direview. Kode belum dimulai.
**Milestone berikutnya:** M0 (Walking Skeleton). Lihat [ROADMAP](docs/living/ROADMAP.md).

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

## Prasyarat (sebelum M0)

- Node.js 22+ dan pnpm (`npm i -g pnpm`): Node sudah terpasang.
- **Docker Desktop**, untuk PostgreSQL lokal. Belum terpasang. Alternatifnya PostgreSQL native untuk Windows.
- Python 3.12 lewat **uv** (`pip install uv` lalu `uv python install 3.12`).
- Git: sudah terpasang.
