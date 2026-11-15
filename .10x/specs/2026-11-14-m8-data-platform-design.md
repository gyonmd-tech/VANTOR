# Spec: M8 — Data Platform, Analitik & Ruang kerja

**Tanggal:** 2026-11-14 · **Status:** Desain disetujui pemilik (3 bagian + visual canvas 15–23) · **Feature slug:** `m8-data-platform` · **Rilis:** v0.9.0 (± 5–6 minggu)
**Keputusan brainstorm:** Q1 **C** riwayat lewat jam simulasi di API untuk semua modul + struk kasir lewat sinkron offline; Q2 **A** 12 bulan volume penuh; Q3 **B** menu Analitik per topik (5 halaman); Q4 **A** forecast → usulan min/max yang disetujui Manajer Purchasing; Q5 **A** satu rilis; Q6 **A** halaman pilih ruang kerja + strip ringkasan masuk M8 (direktori karyawan → parking lot).
**Dasar:** `docs/foundation/10-platform-data-python.md`, ROADMAP M8, ADR-030 (jam simulasi & simulator), ADR-031 (dbt & modul analitik, forecast → usulan min/max), ADR-032 (ruang kerja).
**Visual:** canvas *Vantor Design System* artboard 15–19 (Analitik), 20–21 (Pilih ruang kerja desktop/HP), 22–23 (halaman daftar + strip ringkasan).

## Scope
| # | Fitur |
|---|---|
| D1 | **Jam simulasi** `platform/clock`: `Clock.now()`/`Clock.today()` menggantikan `new Date()`/`jakartaToday()` untuk semua logika tanggal bisnis di modul API. Header `x-sim-date` (YYYY-MM-DD atau ISO waktu) disimpan per request (AsyncLocalStorage) dan **hanya** berlaku bila `SIMULATION_ENABLED=true`, `NODE_ENV≠production`, dan pengguna punya izin `sim.clock` (akun `simulator`). `created_at` tetap waktu nyata; audit mencatat tanggal simulasi |
| D2 | **Simulator** `uv run sim` (`services/data/vantor_data/sim/`): kalender (hari kerja, akhir pekan, Ramadan/Lebaran 2026 ×1,8, akhir tahun ×1,2, gajian, pertumbuhan ± 1%/bulan), aktor hari demi hari paralel (asyncio + httpx): purchasing, gudang, sales, distribusi, kasir (lewat sinkron offline), keuangan (bayar, pelunasan dengan keterlambatan per pelanggan, setoran, tutup periode akhir bulan). Pareto 20/80, kenaikan harga pabrik 2–3×/tahun, kejadian buruk (rusak, kurang, ditolak, selisih kas). `clientId` deterministik + file state → bisa dilanjutkan. `--from/--to` (bawaan 12 bulan sampai kemarin), `--profile small` (1 bulan, 1 toko), `--scale` |
| D3 | **Target volume penuh** (12 bulan): ± 270 rb struk (3 toko), ± 12 rb SO, ± 300 PO, ± 1,5 jt pergerakan stok, ± 300 rb baris jurnal. Harga keranjang kasir dihitung di Python (port aturan `pos-core`, diuji sama dengan API), kiriman sinkron per batch besar |
| D4 | **dbt** `services/data/dbt/` (dbt-postgres): role `analytics_ro` (SELECT ke schema modul, ALL ke `analytics`); `staging` 1:1, `int_sales_unified`, marts: `mart_sales_daily`, `mart_product_abc_xyz`, `mart_margin_by_product`, `mart_stock_position`, `mart_stock_aging`, `mart_ar_aging`, `mart_customer_risk`, `mart_cash_flow_daily`, `mart_store_hourly`, `mart_cashier_daily` (z-score), `mart_delivery_performance`, `mart_demand_daily`; uji unik/tidak null/relasi + rekonsiliasi (penjualan mart = faktur + struk; nilai stok mart = buku stok). `uv run dbt build` manual + otomatis di akhir `sim`; `analytics.refresh_log` |
| D5 | **Modul API `analytics`** (baca saja schema `analytics`, tanpa ketergantungan ke modul lain): endpoint per halaman dengan filter periode/cabang/kategori; setiap jawaban membawa `refreshedAt`; ekspor CSV |
| D6 | **Menu Analitik** — 5 halaman berizin: Penjualan, Stok (termasuk usulan min/max & grafik forecast), Piutang & kas, Toko & kasir, Pengiriman (canvas 15–19). Grafik SVG/HTML sendiri sesuai design system, setiap grafik punya teks alternatif & tabel angka |
| D7 | **Forecast** `services/data/vantor_data/analytics/` (Polars + statsmodels): per produk × lokasi dari `mart_demand_daily` (terjual + permintaan yang tidak terpenuhi); rata-rata bergerak musiman + faktor kalender Lebaran (tabel, maju ± 11 hari/tahun) → ETS bila ≥ 26 minggu; horizon 8 minggu + rentang 80%; backtest MAPE per kelas ABC ke `analytics.forecast_accuracy` |
| D8 | **Usulan min/max** mingguan: min = forecast/hari × lead time + z(kelas: A 1,65 · B 1,28 · C 0,84) × σ × √lead time; max = min + 7 hari permintaan; bulat ke kelipatan satuan beli. `POST /inventory/reorder-proposals` (izin `reorder.propose`, akun layanan); usulan tertunda untuk produk+lokasi yang sama diganti, kedaluwarsa 14 hari; Manajer Purchasing (`reorder.approve`) setujui/tolak per baris atau massal → min/max aktif berubah, audit nilai lama/baru |
| D9 | **Ruang kerja**: definisi di `contracts` (nama, warna, ikon, menu, izin pembuka); `GET /me/workspaces` (yang boleh dibuka + angka "perlu perhatian"); preferensi server `lastWorkspace`, `openLastOnLogin`; halaman `/start` (kartu 1:1 bold, HP 2 kolom); sidebar hanya menu ruang kerja aktif + tombol pindah di kepala sidebar |
| D10 | **Alur masuk**: `next=` → langsung ke sana (ruang kerjanya ikut terpilih); 1 ruang kerja → langsung (kasir `/pos`, sopir `/driver` seperti sekarang); ≥ 2 + "buka terakhir" aktif & masih diizinkan → ruang kerja terakhir; selain itu `/start` |
| D11 | **Strip ringkasan** `SummaryStrip` di halaman daftar utama (PR, PO, tagihan supplier, SO, faktur, trip, stok, transfer, sesi kasir): 3–5 angka real-time dari facade modul + satu grafik tren kecil dari mart (tautan ke Analitik); beranda per peran: 1–2 kartu tren |

> **Perubahan 2026-11-16 (pemilik):** run demo dipangkas ke ± 2 bulan (19 Nov 2025 – 23 Jan 2026) karena 12 bulan terlalu lama di perangkat pengembangan; simulator & profil `full` tetap mendukung 12 bulan dan bisa dilanjutkan.

## Aturan
- DP-R01: tanggal simulasi tidak pernah berlaku untuk pengguna tanpa `sim.clock`, di produksi, atau bila `SIMULATION_ENABLED` mati — header diabaikan, bukan ditolak.
- DP-R02: simulator hanya menulis lewat API (aturan bisnis sama dengan pengguna asli); bulan yang sudah ditutup tidak bisa ditulisi, sehingga simulasi berjalan maju.
- DP-R03: Analitik hanya membaca schema `analytics`; angka operasional real-time tetap dari modul. Setiap halaman menampilkan waktu data.
- DP-R04: forecast tidak pernah mengubah operasional langsung — hanya usulan min/max yang disetujui orang.
- DP-R05: ruang kerja mengatur tampilan, bukan hak akses; setiap endpoint tetap memeriksa izin.
- DP-R06: data analitik hanya untuk pemegang izin halaman terkait (`analytics.sales.view`, `analytics.stock.view`, `analytics.finance.view`, `analytics.store.view`, `analytics.delivery.view`).

## Data
`analytics` schema (milik dbt + `refresh_log`, `forecast_daily`, `forecast_accuracy`); `inventory.reorder_proposals` (produk, lokasi, min/max lama & usulan, forecast/hari, lead time, kelas, alasan, status PENDING/APPROVED/REJECTED/EXPIRED/SUPERSEDED, dibuat, diputus oleh/kapan); `core.user_preferences` (`last_workspace`, `open_last_on_login`); izin baru `sim.clock`, `reorder.propose`, `reorder.approve`, `analytics.*.view`; role DB `analytics_ro`; akun `simulator` & `analytics-bot` hanya di seed dev/demo.

## Test
Unit: jam simulasi (header diabaikan tanpa izin/produksi/flag), pemetaan izin → ruang kerja, alur tujuan masuk. Pytest: kalender & aktor simulator, port harga kasir = `pos-core`, forecast pada data sintetis berpola, rumus min/max. Integration: dokumen bertanggal mundur di tiap modul (jurnal & periode benar, bulan tertutup ditolak), usulan min/max (buat, ganti, setujui, tolak, kedaluwarsa, audit), `/me/workspaces` per peran, endpoint analitik (izin, filter, `refreshedAt`). dbt test + rekonsiliasi. E2E: masuk → pilih ruang kerja → ruang kerja → strip; pengguna satu ruang kerja langsung masuk; 5 halaman Analitik; setujui usulan min/max. Simulator `--profile small` di DB tes (uji asap); run penuh 12 bulan sekali di DB dev — durasi & volume dicatat di review.

## Di luar scope
Direktori karyawan/HR, penjadwal dbt di server (cron demo menyusul), forecast per pelanggan, AI Office 3D (M9).
