# SDE — M8 Data Platform, Analitik & Ruang kerja (2026-11-15)

## Dibangun
- **Jam bisnis** (ADR-030): `clock` di `domain-kit`; `platform/clock/sim-clock.ts` (AsyncLocalStorage, `x-sim-date`, izin `core.sim.clock` tidak diberikan ke ADMIN, `SIMULATION_ENABLED` & bukan produksi); semua tanggal bisnis modul memakai `clock`; handler outbox berjalan pada waktu event; rute perangkat (`/pos/offline-pack`, `/pos/sync`) ikut tanggal simulasi bila membawa sesi simulator.
- **Database demo** `vantor_demo` + `apps/api/scripts/demo-db.mjs` (drop/create/run, port 4100), launch `api-demo`.
- **Simulator** `uv run sim` (`vantor_data/sim/`): kalender (libur nasional, Ramadan/Lebaran 2026, akhir pekan, gajian, pertumbuhan), setup (akun `simulator`, peran SIMULATOR untuk akun demo, master & stok awal sehari sebelum mulai), aktor purchasing (reorder → PO → approval → GR → faktur → bayar), grosir & distribusi (pakai ulang `distribution/load.Seeder.run_trip`, isi ulang toko 2×/minggu, kebiasaan bayar pelanggan), kasir (sinkron offline, harga lewat proses Node `pos-core/bin/pricer.cjs`), keuangan (modal, biaya bulanan, setoran toko, pencairan QRIS/EDC, tutup buku akhir bulan). `clientId` deterministik + `out/sim-state.json` → bisa dilanjutkan; dbt otomatis di akhir.
- **dbt** `services/data/dbt` (`uv run analytics-dbt`): staging, `int_sales_unified`, 15 mart, uji unik/relasi/nilai + rekonsiliasi penjualan & stok, `refresh_log`, grant baca ke `app_rw`.
- **API** modul `analytics` (5 topik + `trend` + `forecast`), usulan min/max di inventory (`/inventory/reorder-proposals` propose/list/decide), preferensi ruang kerja `/me/workspace`.
- **Web**: `/start` (kartu ruang kerja 1:1 bold, HP 2 kolom), sidebar per ruang kerja + tombol pindah, alur masuk ADR-032, menu Analitik 5 halaman, `SummaryStrip` di 9 halaman daftar, persetujuan usulan + grafik forecast.
- **Forecast** `uv run forecast`: rata-rata bergerak musiman / ETS, faktor Lebaran, rentang 80%, backtest MAPE per ABC, usulan dikirim lewat API.

## Penyimpangan dari spec / rencana
- **Harga kasir simulator dihitung oleh proses Node pendamping** yang memakai `@vantor/pos-core` langsung, bukan port ke Python — tidak mungkin beda satu rupiah dengan server.
- **Simulasi di database terpisah `vantor_demo`** (bukan DB dev): riwayat mulai Nov 2025 tidak bisa ditulis ke DB yang sudah punya stok bertanggal Nov 2026. Persetujuan pemilik untuk membuat & mengosongkan DB demo.
- **Akun demo diberi peran SIMULATOR** (selain akun `simulator`) agar kasir, salesman, sopir, dan penyetuju bertindak pada tanggal simulasi — hanya di DB demo/dev dengan `SIMULATION_ENABLED`.
- **Angka "perlu perhatian" ruang kerja** dari ringkasan modul yang sudah ada (endpoint dashboard), bukan endpoint baru per ruang kerja; `/me/workspace` hanya preferensi.
- **Ruang kerja Gudang** dibuka oleh izin kerja gudang (transfer/opname/penyesuaian), bukan `inventory.stock.view` — kasir boleh melihat stok tanpa mendapat ruang kerja Gudang.
- Persetujuan usulan min/max oleh **Manajer Operasional / Direktur** (tidak ada peran "Manajer Purchasing" di seed).

## Bug yang ditemukan saat verifikasi
- Posting setelah approval berjalan di worker outbox → memakai tanggal nyata. Diperbaiki: handler berjalan pada waktu event.
- Paket offline dibuat tanpa sesi → harga "hari ini". Diperbaiki: rute perangkat membaca sesi simulator.
- `demo-db.mjs` mewarisi `API_PORT` dari `.env` → API demo di port 4000. Diperbaiki (selalu 4100).
- Batas 50 kejadian per `/pos/sync`; status stop trip `DONE/PARTIAL/REJECTED`; stok "mati" untuk barang baru; strip menunggu data → semua diperbaiki.
- E2E lama mengharapkan `/dashboard` setelah masuk → kini menerima halaman ruang kerja.
- **Run penuh pertama dibuang (2026-11-15)**: (1) API demo mati di tengah hari 26 Feb → sesi kasir TK-CBT & TK-BKS menggantung, tiap hari berikutnya ditolak (±52 hari tanpa penjualan 2 toko) dan jurnal HPP sesi itu tak pernah terbentuk (selisih persediaan Rp 14,9 jt). Diperbaiki: `Cashiers` menutup sesi yang tertinggal saat lanjut (`StoreRegister.recover`, sebagai Manajer Ops pada tanggal sesinya). (2) Tutup buku gagal sejak Des: nilai dokumen stok dibulatkan **per baris** lalu dijumlah, buku stok membulatkan sekali → selisih sistematis ±Rp 10/bulan, melebihi toleransi Rp 10. Diperbaiki: `stock-engine` membulatkan sekali per dokumen; toleransi cek persediaan = maks(Rp 10, Rp 0,005 × jumlah dokumen stok). `vantor_demo` dibuat ulang, run penuh diulang dari awal.

- **Zona waktu koneksi database (2026-11-16)**: adapter `@prisma/adapter-pg` mengirim & membaca timestamp sebagai teks UTC tanpa zona; server Postgres lokal berzona default Asia/Bangkok → setiap instan yang ditulis aplikasi tersimpan 7 jam lebih awal (tak terlihat di aplikasi karena pembacaan membalikkannya, tetapi salah untuk SQL yang mengubah waktu ke jam/tanggal WIB: mart dbt per jam, `confirmed_date`, laporan). Diperbaiki: semua sesi `-c timezone=UTC` (`PG_UTC` di PrismaService + seed) + tes integrasi. **Data lama** di DB dev dan run penuh ke-2 `vantor_demo` (API demo sengaja tidak di-restart, keputusan pemilik: demo lanjut) tetap tergeser −7 jam; dicatat di review.

## Utang teknis
- TD-45: penjadwal dbt + forecast di server demo (sekarang manual / akhir `sim`).
- TD-46: run penuh 12 bulan ± 5 jam di laptop pengembangan (paralel per toko sudah); demo dipangkas ke ± 2 bulan.
- TD-47: aturan lint untuk `new Date()` di logika tanggal bisnis (sekarang konvensi + review).
- TD-48: usulan min/max untuk produk tanpa aturan sebelumnya ikut dikirim semua — perlu ambang permintaan minimum.
- TD-49: timestamp di DB dev & `vantor_demo` (run ke-2) tergeser −7 jam dari sebelum perbaikan sesi UTC — skrip koreksi atau bangun ulang; uji CI dengan zona server ≠ UTC.
