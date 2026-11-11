# Jurnal Kerja

**Dokumen hidup.** Isi setiap akhir sesi kerja (maks. 5 menit). Entri terbaru di **atas**.
Gunanya: saat kembali setelah jeda (seminggu atau sebulan), kamu langsung tahu harus mulai dari mana.

---

## Format entri

```
### YYYY-MM-DD — <judul singkat> (<durasi>)
- **Selesai:** ...
- **Macet / pertanyaan:** ...
- **Berikutnya:** <task ID dari ROADMAP>
```

---

### 2026-11-11 — M5 Sales Grosir + AR selesai (sesi 10)
- **Selesai:** brainstorm Q1–Q5 (DO sederhana, approval kredit, giro + tagihan salesman, retur dengan approval, promo), ADR-019/020/021, modul `sales` + reservasi stok + mesin promo, menu Penjualan, `seed-sales` (checklist piutang selisih 0).
- **Macet / pertanyaan:** –
- **Berikutnya:** merge `feat/m5-sales`, tag v0.6.0, lalu M6 Distribusi (pick list, trip, halaman sopir di atas surat jalan M5).

### 2026-11-10 — M4 Accounting selesai (sesi 9)
- **Selesai:** brainstorm Q1–Q5 (replay, bayar banyak tagihan, per cabang, kunci periode + pengalihan, bukti kas), ADR-017/018, modul `accounting` + menu Keuangan, replay data dev (selisih 0), `seed-accounting`. 173 unit, 72 integration, 8 E2E, 12 pytest lulus.
- **Macet / pertanyaan:** –
- **Berikutnya:** merge `feat/m4-accounting`, tag v0.5.0, lalu M5 Sales Grosir + AR (jurnal penjualan & piutang ke mesin posting yang sama).

### 2026-11-10 — M3 Purchasing selesai (sesi 8)
- **Selesai:** brainstorm Q1–Q4 (diskon bertingkat+bonus, PR opsional, toleransi+karantina, 3-way match), ADR-015/016, modul `purchasing` (PR, PO, GR, retur, tagihan, outstanding), halaman web + dashboard, `seed-purchasing`. 158 unit, 63 integration, 7 E2E, 9 pytest lulus.
- **Macet / pertanyaan:** –
- **Berikutnya:** merge `feat/design-polish` + `feat/m3-purchasing`, tag v0.4.0, lalu M4 Accounting (jurnal dari event GR/tagihan).

### 2026-11-10 — Design system v1 & dashboard per peran (sesi 7)
- **Selesai:** analisis referensi, mockup (kanvas: fondasi, komponen, dashboard gudang & toko), token + komponen ui/kit baru, sidebar baru, `/dashboard` per peran + API ringkasan. 142 unit, 54 integration, 6 E2E lulus.
- **Macet / pertanyaan:** sisa 2 opname dari E2E yang gagal mengunci rak E2E di dev DB (aman; bisa dibatalkan di Stock opname).
- **Berikutnya:** merge `feat/design-system`, lalu M3 Purchasing memakai komponen baru.

### 2026-11-10 — M2 Inventory selesai (sesi 6)
- **Selesai:** schema `inventory`, mesin stok (FEFO, rata-rata bergerak, aturan minus per jenis gudang), transfer dengan stok dalam perjalanan, opname kunci per rak dengan scan, penyesuaian lewat approval ADJ (event), laporan & min/max, importer stok awal/min-max, web Inventory, data dummy stok. 142 unit, 53 integration, 6 E2E, 7 pytest lulus.
- **Macet / pertanyaan:** TD-15 peringatan pg "client.query saat masih query" (dari pola M1, bukan blocker). Merge & tag v0.3.0 menunggu persetujuan pemilik.
- **Berikutnya:** M3 Purchasing — PR → PO (approval) → GR memakai `InventoryFacade.receive` (rata-rata bergerak dari harga beli).

### 2026-11-09 — M1b Master Data & Data Hub selesai (sesi 5)
- **Selesai:** kategori/merek, satuan & barcode, mitra & alamat, daftar harga bertanggal berlaku, Data Hub (xlsx/csv, pratinjau, semua-atau-tidak, ekspor), data dummy lewat Data Hub. 110 unit, 38 integration, 5 E2E lulus.
- **Macet / pertanyaan:** TD-14 (CSV injection pada ekspor) sebelum produksi.
- **Berikutnya:** M2 Inventory — brainstorm & riset kasus gudang (opname, batch/ED, transfer).

### 2026-11-09 — M1a Fondasi Administrasi selesai (sesi 4)
- **Selesai:** API & web M1a lengkap (organisasi, pengguna, peran, pengaturan, penomoran, approval + inbox HP, analitik sistem, audit, akun saya). 69 unit, 27 integration, 4 E2E lulus. 5 bug UI/kontrak ditemukan & diperbaiki.
- **Macet / pertanyaan:** —
- **Berikutnya:** M1b — master data lengkap, daftar harga per saluran & cabang, banyak alamat pelanggan, Data Hub impor/ekspor.

### 2026-11-09 — Rename ke Vantor & push ke GitHub (sesi 3)
- **Selesai:** nama project diganti Sinergi → Vantor di kode, paket, UI, DB, dan dokumen (ADR-008). Semua test lulus ulang. Repo didorong ke github.com/gyonmd-tech/VANTOR.
- **Macet / pertanyaan:** `pg_hba.conf` masih `trust`.
- **Berikutnya:** cek hasil CI pertama di GitHub → riset kasus `core` → rinci M1.

### 2026-11-09 — M0 Walking Skeleton selesai (sesi 2)
- **Selesai:** monorepo, API NestJS 12 + Prisma 7, auth/CSRF/RBAC, audit, outbox, modul produk, web Next.js 16, data Python, CI. Semua test lulus (41 unit, 14 integration, 2 E2E). 6 bug ditemukan & diperbaiki (lihat `.10x/reviews/2026-11-09-qa-report.md`).
- **Macet / pertanyaan:** `pg_hba.conf` masih `trust` (perlu dikembalikan ke `scram-sha-256` sebagai Administrator). Node 22.14 sebaiknya di-upgrade.
- **Berikutnya:** merge `feat/m0-walking-skeleton` → tag `v0.0.1` → riset kasus untuk spek `core` → rinci task M1.

### 2026-11-08 — Brainstorming & dokumen fondasi (sesi 1)
- **Selesai:** studi kasus ditetapkan (distributor retail + grosir), stack dipilih (Next.js + NestJS + PostgreSQL + Python), dokumen fondasi 01–11, dokumen hidup, template, dan ADR 001–007 ditulis.
- **Macet / pertanyaan:** Docker belum terpasang. Review dokumen oleh pemilik project.
- **Berikutnya:** review dokumen → 0.1 (pasang prasyarat) → mulai M0.
