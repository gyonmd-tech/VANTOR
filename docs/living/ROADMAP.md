# ROADMAP — Vantor ERP

**Dokumen hidup.** Diupdate setiap task atau milestone selesai, dan saat review mingguan.
**Terakhir diupdate:** 2026-11-14 · **Milestone aktif:** M8 Data Platform & Dashboard (M7 selesai, v0.8.2)

> Estimasi memakai **minggu efektif** dengan asumsi ± 15–20 jam kerja per minggu. Setiap milestone diakhiri dengan **demo yang bisa dijalankan**, bukan sekadar "kode selesai".

---

## Ringkasan

| # | Milestone | Hasil yang bisa didemokan | Estimasi | Status |
|---|---|---|---|---|
| M0 | Walking Skeleton | Login → CRUD Produk → tersimpan di Postgres → tampil di web, CI hijau | 1–2 mgg | ✅ Selesai (CI hijau 2026-11-09) |
| M1a | Fondasi Administrasi | Area `/admin`: organisasi, user & peran, pengaturan, penomoran, mesin approval + inbox HP, analitik sistem | 2,5 mgg | ✅ Selesai 2026-11-09 |
| M1b | Master Data & Data Hub | Master lengkap, harga per saluran & cabang (bertanggal berlaku), banyak alamat pelanggan, impor/ekspor Excel+CSV, data dummy | 2,5–3 mgg | ✅ Selesai 2026-11-09 |
| M2 | Inventory | Stock ledger, batch/ED, transfer DC→toko, opname, moving average | 3 mgg | ✅ v0.3.0 |
| M3 | Purchasing | PR → PO (approval) → GR parsial → supplier invoice → retur | 2–3 mgg | ✅ v0.4.0 |
| M4 | Accounting | COA, outbox + jurnal otomatis dari M2/M3, AP, kas/bank, neraca saldo, L/R, neraca | 3 mgg | ✅ v0.5.0 |
| M5 | Sales Grosir + AR | SO, limit kredit, faktur, pelunasan, retur, umur piutang | 3 mgg | ✅ v0.6.0 |
| M6 | Distribusi | Pick list → STAGING, trip (DO + transfer + muatan balik), halaman sopir offline, bukti terima, COD, Kas Sopir & Tutup trip | 4–5 mgg (Q7 A) | ✅ v0.7.0 |
| M7 | POS Kasir | M7a v0.8.0 kasir online (terminal, sesi laci, bon grosir, PIN, retur, voucher, setoran, pencairan, demo Docker) · M7b v0.8.1 offline penuh · M7c v0.8.2 perangkat & kontrol | ± 8 mgg (Q8 B) | ✅ M7a ✅ v0.8.0 · M7b ✅ v0.8.1 · M7c ✅ v0.8.2 |
| M8 | Data Platform & Dashboard | Simulator (demo ± 2 bulan), dbt marts, Analitik 5 halaman, ruang kerja, forecast → usulan min/max | 5–6 mgg | ✅ v0.9.0 |
| M9 | AI Office 3D | M9a v0.10.0 Kantor 3D pixel + 3D (Replay/Live, 10 peran, HUD game) · M9b v0.10.1 Asisten AI (ruang kerja untuk semua karyawan, model bebas diatur di Administrasi) | 3–4 mgg + 2 mgg | M9a ✅ v0.10.0 · M9b ✅ v0.10.1 · revisi tampilan ✅ v0.10.2 |
| | **Total** | | **± 28–31 mgg (± 7 bulan)** | |

Status: ⬜ belum · 🟦 berjalan · ✅ selesai · ⛔ terblokir

```mermaid
gantt
    title Rencana (minggu ke-)
    dateFormat X
    axisFormat %s
    section Fondasi
    M0 Walking Skeleton :m0, 0, 2
    M1a Fondasi Admin   :m1a, after m0, 3
    M1b Master & Data Hub :m1b, after m1a, 3
    section Operasional
    M2 Inventory        :m2, after m1b, 3
    M3 Purchasing       :m3, after m2, 3
    M4 Accounting       :m4, after m3, 3
    M5 Sales + AR       :m5, after m4, 3
    M6 Distribusi       :m6, after m5, 2
    M7 POS Kasir        :m7, after m6, 3
    section Showcase
    M8 Data & Dashboard :m8, after m7, 3
    M9 AI Office 3D     :m9, after m8, 4
```

## Arah produk: modul kerja untuk banyak jenis usaha (pemilik, 2026-11-16)

Vantor adalah **prototipe kumpulan modul kerja yang ditawarkan ke berbagai perusahaan**, bukan ERP untuk satu jenis usaha (distributor PT Sumber Makmur hanyalah studi kasus/demo). Modul berikutnya (urutan & lingkup diputuskan lewat brainstorm per modul):

| Modul (rencana) | Gambaran awal |
|---|---|
| HRD | Data karyawan (direktori — parking lot M8), absensi, cuti, penggajian, rekrutmen |
| Data center / Data analyst | Katalog data, kueri & dashboard bebas, ekspor, kualitas data |
| IT support / Security | Tiket helpdesk, aset IT, akses & audit keamanan |
| Aftersales | Garansi, servis, keluhan pelanggan, retur purna jual |
| Digital marketing | Kampanye, prospek, kanal iklan, ROI |
| Admin sosial media | Kalender konten, posting, interaksi & laporan |
| Designer | Permintaan desain, aset merek, revisi & persetujuan |
| Auditor | Program audit, sampel, temuan & tindak lanjut di atas jejak audit yang sudah ada |
| Manajer / Project manager | Proyek, tugas, milestone, beban kerja, laporan kemajuan |

Prinsip yang mengikat semua modul (dan M9b): modul bisa **dinyalakan/dimatikan per perusahaan**; ruang kerja, izin, menu, peran Kantor 3D, dan tool Asisten AI **didaftarkan per modul** (bukan dikodekan untuk distribusi); istilah & data contoh tidak mengunci satu industri.

## Titik aman (kalau waktu terbatas)

Project ini dirancang supaya **setiap titik berhenti tetap bernilai**:

| Berhenti setelah | Yang kamu miliki |
|---|---|
| M1 | Fondasi ERP siap pakai ulang (auth, RBAC, master, approval), sudah layak jadi portofolio |
| M4 | Sistem pembelian + gudang + akuntansi yang **tertutup dan teruji**, bisa dipakai perusahaan kecil |
| M7 | ERP distributor lengkap untuk operasional harian |
| M9 | Showcase penuh: data besar, dashboard, dan AI Office 3D |

---

## M0 — Walking Skeleton (detail)

**Tujuan:** semua lapisan tersambung dari ujung ke ujung dengan fitur paling kecil, supaya milestone berikutnya tinggal mengisi.

| # | Task | Estimasi | Status |
|---|---|---|---|
| 0.1 | Pasang prasyarat: pnpm, uv, PostgreSQL 16 native (pengganti Docker) | 1 jam | ✅ |
| 0.2 | Inisialisasi monorepo: pnpm workspace, Turborepo, `packages/config` (tsconfig, eslint, prettier) | 2 jam | ✅ |
| 0.3 | `infra/docker-compose.yml`: Postgres 17 + init script (schema `core`, role `app_rw` & `analytics_ro`) | 2 jam | ✅ |
| 0.4 | `apps/api`: NestJS + Prisma + Pino + Problem Details + health check | 3 jam | ✅ |
| 0.5 | `packages/domain-kit`: `Money`, `Quantity`, `Result`, `DomainError` + unit test | 3 jam | ✅ |
| 0.6 | `packages/contracts`: Zod schema `Product` + pipeline validasi Nest | 2 jam | ✅ |
| 0.7 | Auth minimal: user seed, login, session cookie, guard, `GET /me` | 4 jam | ✅ |
| 0.8 | Modul `core/products`: CRUD + permission + audit log (pola acuan untuk semua modul) | 4 jam | ✅ |
| 0.9 | Outbox table + worker kosong + 1 event `ProductCreated` (bukti pola event) | 3 jam | ✅ |
| 0.10 | `apps/web`: Next.js + Tailwind + shadcn, layout app shell, login, daftar & form produk | 5 jam | ✅ |
| 0.11 | Lint batas modul (dependency-cruiser) | 1 jam | ✅ |
| 0.12 | Test: unit (domain-kit), integration (produk + DB), 1 E2E Playwright (login → tambah produk) | 4 jam | ✅ |
| 0.13 | `services/data`: proyek uv + skrip cek koneksi `analytics_ro` | 1 jam | ✅ |
| 0.14 | GitHub Actions CI (lint, typecheck, test dengan service Postgres) | 2 jam | ✅ |
| 0.15 | Demo M0 + tag `v0.0.1` + update CHANGELOG | 1 jam | ✅ |

**Kriteria selesai M0:** `pnpm dev` menjalankan web + api, login sebagai admin, tambah produk, produk tampil di daftar, audit log dan outbox event tercatat, serta CI hijau.

## M1–M9 (garis besar task)

Detail task setiap milestone ditulis **saat milestone sebelumnya hampir selesai**, berdasarkan spek modul yang sudah `Ready`.

- **M1 (dipecah 2026-11-09, lihat `.10x/specs/2026-11-09-m1a-admin-foundation-design.md`):** org (cabang/gudang/lokasi) · user & role UI · permission sync · cakupan cabang · master produk lengkap (UoM, barcode, kategori, merek) · partner + profil · price list · approval engine + inbox · penomoran · import CSV · notifikasi in-app
- **M2:** stock ledger & balance · batch/ED · moving average · facade `receive/issue/reserve` · transfer · opname & adjustment · reorder point · kartu stok
- **M3:** PR · PO + approval + PDF · GR parsial (batch, rusak) · supplier invoice + 3-way match · retur pembelian · laporan PO outstanding
- **M4:** COA & mapping · periode · outbox handler → jurnal (GR, PI, PAY, ADJ) · AP sub-ledger + pembayaran · kas/bank · laporan keuangan · halaman antrean event · invarian I1–I9
- **M5:** customer profile · SO + reservasi + limit kredit · faktur · pelunasan + alokasi · retur · AR aging · posting jurnal
- **M6:** pick list (STAGING, ganti batch, kurang) · trip & armada (DO, transfer toko, jemput retur/PO) · `/driver` mobile + antrean offline idempoten · bukti terima (foto, TTD, nama, GPS) · COD & tagihan sopir · uang jalan, biaya + approval, Tutup trip (Kas Sopir, Piutang Karyawan) · return-to-warehouse · laporan ketepatan kirim, utilisasi armada, biaya per trip
- **M7:** terminal & shift · layar POS · promo engine · pembayaran campuran · struk thermal · retur struk · PIN override · setoran · posting ringkasan shift · deploy demo VPS
- **M8:** simulator (aktor, kalender, profil small/full) · dbt staging & marts · dashboard per peran · forecast & reorder suggestion · exception report
- **M9:** ADR app 3D · scene & aset · binding event SSE · mode replay · asisten AI (tool use read-only) · video demo

## Log perubahan roadmap

| Tanggal | Perubahan | Alasan |
|---|---|---|
| 2026-11-08 | Roadmap awal dibuat | Fase 0 brainstorming |
| 2026-11-09 | M0 selesai; Postgres native menggantikan Docker | Docker belum terpasang |
| 2026-11-09 | M1 dipecah menjadi M1a (admin) & M1b (master data + Data Hub) | Ide pemilik: halaman Administrasi & impor/ekspor |
| 2026-11-09 | M1a selesai (v0.1.0) | Semua kriteria terima lulus |
| 2026-11-09 | M1b selesai (v0.2.0) | Data dummy master masuk lewat Data Hub |
| 2026-11-16 | M8 v0.9.0 & M9a v0.10.0 dirilis; M9b Asisten AI dirancang; arah produk: modul kerja lintas industri (HRD, data, IT/security, aftersales, digital marketing, sosmed, designer, auditor, manajer/PM) | Penjelasan pemilik |
| 2026-11-16 | M9b v0.10.1 Asisten AI dan v0.10.2 revisi tampilan (sidebar mengambang, panel & halaman Asisten AI, Kantor 3D layar penuh, font & warna design system) dirilis; berikutnya brainstorm modul HRD | Permintaan pemilik |
