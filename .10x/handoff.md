# Handoff → pemilik (contoh visual HRD-1) / SDE (M10 HRD-1)

Status: v0.10.2 dirilis (CI hijau). M10 HRD-1 dirancang: spec `.10x/specs/2026-11-17-m10-hrd-design.md`, ADR-037 (saklar modul) & ADR-038 (HRD), rencana 10 tugas `decisions/engineering-manager/m10-hrd.md`. Branch `feat/m10-hrd`. Berikutnya: contoh visual layar utama (Karyawan, Kehadiran hari ini, absen dari HP, kalender jadwal, Administrasi › Modul) di kanvas design system Vantor, lalu tugas 1 (saklar modul).

---

# Handoff → pemilik (tinjau spec v0.10.2) / SDE (revisi tampilan)

Status: M9b v0.10.1 dirilis (CI hijau). v0.10.2 "Revisi tampilan" dirancang: spec `.10x/specs/2026-11-16-v0102-ui-design.md`, ADR-036, rencana 7 tugas `decisions/engineering-manager/v0102-ui.md`, kanvas acuan https://claude.ai/artifact/1Zz4cJA5YSzxgVLrrWFJYn. Branch `feat/v0102-ui`. Murni web (tanpa API/izin/data). Mulai dari tugas 1 (token & font design system) karena mengubah semua layar. Sesudah rilis: brainstorm modul HRD.

---

# Handoff → pemilik (M9a siap rilis v0.10.0) / berikutnya (M9b tanya-jawab AI)

Status: M9a selesai di `feat/m9a-office` — review `.10x/reviews/2026-11-16-m9a-review.md`, keputusan `decisions/*/m9a-office-3d.md`, CHANGELOG 0.10.0. Menunggu persetujuan merge + tag v0.10.0 + push.

Coba: `api-demo` (4100) + web demo build (`API_ORIGIN=http://localhost:4100`) di 3200 → `/office`. Sisa: TD-50..53 (event setoran, KPI awal Live, fps di E2E, satu toko per scene). M9b (v0.10.1): tanya-jawab AI (Claude + tool hanya-baca) — perlu brainstorm (API key, batas biaya, data yang boleh dibaca).

---

# Handoff → pemilik (M8 siap rilis v0.9.0) / SDE berikutnya (M9a Kantor 3D)

Status: M8 selesai di `feat/m8-data-platform` — review `.10x/reviews/2026-11-16-m8-review.md`, keputusan `decisions/{architect,engineering-manager,sde,dba,security,qa}/m8-data-platform.md`, CHANGELOG 0.9.0. Menunggu persetujuan merge + tag v0.9.0 + push.

Data demo: `vantor_demo` 19 Nov 2025 – 23 Jan 2026 (keputusan pemilik: dipangkas dari 12 bulan). Jalankan `api-demo` (4100) + `web-demo` (3200). dbt: `uv run analytics-dbt --db vantor_demo --vars "{app_ts_fix_hours: 7}"` (run ini ditulis sebelum perbaikan zona waktu). Perpanjang data: `cd services/data && uv run sim --api http://localhost:4100 --profile full`.

M9a (v0.10.0, ADR-033/034): branch `feat/m9a-office` (dari M8) sudah berisi tugas 1–3 (contracts, SSE Live, Replay + mart `mart_office_timeline`); rebase ke `main` sesudah merge M8, lalu tugas 4 (halaman `/office` R3F). Sisa M8: TD-45..49.

---

# Handoff → pemilik (tinjau spec M8) / SDE (M8 Data Platform, Analitik & Ruang kerja)

Spec: `.10x/specs/2026-11-14-m8-data-platform-design.md` · ADR-030 (jam simulasi & simulator), ADR-031 (dbt, modul analitik, forecast → usulan min/max), ADR-032 (ruang kerja) · rencana 10 tugas `decisions/engineering-manager/m8-data-platform.md` · branch `feat/m8-data-platform`. Visual: canvas *Vantor Design System* artboard 15–23.

Titik sambung: `jakartaToday()` ada di `core/pricing/domain/price.ts` dan `inventory/domain/stock.ts` (dua salinan) → satu `Clock`; tutup periode ADR-018; sinkron offline `/pos/sync` (ADR-028) untuk struk lampau; min/max M2 (`/inventory/reorder`, `reorder.importer.ts`); seed Python `services/data/vantor_data/*` (pola `Client`, `Register`, `history.py`).

---

# Handoff → pemilik (M7c siap rilis v0.8.2) / SDE berikutnya (M8 Data Platform)

Status: M7c selesai di `feat/m7c-pos-devices` — review `.10x/reviews/2026-11-14-m7c-review.md`, keputusan `decisions/{sde,dba,security}/m7c-pos-devices.md`, CHANGELOG 0.8.2. Menunggu persetujuan merge + tag v0.8.2 + push.

Mencoba tanpa perangkat: ubah terminal di Toko › Terminal & pembayaran → Perangkat → pilih Simulator (printer, timbangan, EDC) dan Monitor kedua (layar pelanggan). Riwayat kontrol: `cd services/data && uv run seed-pos --days 14` (kasir TK-BKS ditandai di beberapa hari).

Sisa POS: TD-37..40 (M7b), TD-41..44 (ReceiptDoc untuk laporan sesi & Z, layar terpisah saat offline, snapshot layar di memori, EDC & printer fisik). M8 berikutnya: simulator 12 bulan, dbt marts, dashboard per peran, forecast reorder.

---

# Handoff → pemilik (M7b siap rilis v0.8.1) / SDE berikutnya (M7c perangkat & kontrol)

Status: M7b selesai di `feat/m7b-pos-offline` — review `.10x/reviews/2026-11-13-m7b-review.md`, keputusan `decisions/*/m7b-pos-offline.md`, CHANGELOG 0.8.1. Menunggu persetujuan merge + tag v0.8.1 + push.

M7c (v0.8.2, ADR-027): ReceiptDoc → ESC/POS, WebUSB/WebSerial printer & laci, cetak kiosk, layar pelanggan, kamera, timbangan, EDC + simulator, retur tanpa struk + laporan kontrol. Sisa M7b: TD-37..40 (tukar barang & X offline, daftar kiriman ditolak di kasir, `seed-pos --offline` lebih lengkap, uji reload offline di CI).

Catatan: uji reload offline butuh build produksi — `pnpm --filter @vantor/web build`, jalankan `next start --port 3100` (launch `web-prod`), lalu `E2E_BASE_URL=http://localhost:3100 npx playwright test e2e/m7b-offline.spec.ts`.

---

# Handoff → pemilik (M7a siap rilis v0.8.0) / SDE berikutnya (M7b offline)

Status: M7a selesai di `feat/m7a-pos` — review `.10x/reviews/2026-11-13-m7a-review.md`, keputusan `decisions/{sde,dba,security}/m7-pos.md`, CHANGELOG 0.8.0. Menunggu persetujuan merge + tag v0.8.0 + push.

M7b (v0.8.1, offline penuh, ADR-025): katalog & harga di IndexedDB per terminal, antrean tulisan dengan `clientId` (server sudah idempoten), nomor struk offline per terminal, sinkron + konflik, service worker untuk `/pos`. M7c (v0.8.2): lapisan driver perangkat (ADR-027) + simulator, ESC/POS, laci, display pelanggan, kontrol tambahan.

Catatan demo: `uv run seed-pos` hanya mengisi hari ini; `infra/demo/README.md` untuk Docker Compose (perlu diuji di mesin ber-Docker, TD-35).

---

# Handoff → SDE (M7a POS Kasir online)

Spec: `.10x/specs/2026-11-12-m7-pos-design.md` · ADR-025 (offline-first; M7a sudah memakai `clientId` di semua tulisan), ADR-026 (perantara & jurnal ringkas sesi), ADR-027 (driver perangkat) · rencana: `decisions/engineering-manager/m7-pos.md` (M7a 11 tugas). Branch: `feat/m7a-pos`.

Titik sambung:
- Harga & promo: `PricingFacade` (RETAIL per cabang toko; daftar harga pelanggan grosir), mesin promo ADR-021.
- Stok: lokasi toko RAK-DISPLAY (lokasi jual terminal) & karantina toko; movement POS/PRN dengan mode jurnal SUMMARY (EventPoster harus melewatinya).
- Bon: `SalesFacade` faktur + cek limit/tunggakan seperti SO (ADR-019/020); nota kredit untuk retur bon.
- Rekening kas sistem per toko/penyedia memakai pola Kas Salesman/Kas Sopir (ADR-020/024). Akun (ADR-026 revisi): 1-1150 Kas Laci, rekening Kas Toko yang ada = brankas, 1-1350 Piutang EDC/QRIS, 2-1600 Utang Voucher (baru), 4-1200, 4-1900, 6-1900 Beban MDR (baru).
- Lampiran foto kas kecil: pola `distribution.attachments`.
- Pola wajib: facade `public/`, kode error → HTTP, migrasi `migrate diff` + `deploy` (+ SQL manual), izin 3 bagian, build `dist` + restart API dev, Zod `.optional()` di luar union (dan `''`/`null` sebelum `coerce`), Suspense untuk hook URL/tanggal, E2E `workers: 1`, jangan baca `.env`.
- Data dummy: `seed-master` → `seed-stock` → `seed-purchasing` → `accounting:replay` → `seed-accounting` → `seed-sales` → `seed-distribution` → `seed-pos` (baru).
