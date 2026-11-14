# Architect — M8 Data Platform, Analitik & Ruang kerja (2026-11-14)
- ADR-030: satu sumber waktu `platform/clock`; tanggal simulasi per request (AsyncLocalStorage) hanya untuk akun `sim.clock` di non-produksi dengan `SIMULATION_ENABLED`; outbox memakai tanggal event; urutan waktu dijaga tutup periode.
- Simulator Python menulis hanya lewat API; kasir lewat `/pos/sync` dengan harga dihitung di Python (port `pos-core`, diuji sama); `clientId` deterministik → bisa dilanjutkan.
- ADR-031: dbt (`analytics_ro` SELECT → schema `analytics`), modul API `analytics` baca-saja tanpa impor modul lain, `refreshedAt` di setiap jawaban; forecast Python → `analytics.forecast_*`; usulan min/max lewat API + persetujuan, bukan tulis langsung.
- ADR-032: ruang kerja didefinisikan di `contracts`, dihitung dari izin; preferensi di server; bukan batas keamanan.
- Mode gagal: header simulasi di produksi (diabaikan, diuji); mart basi (`refreshedAt` tampil); dbt gagal (halaman tetap tampil data terakhir + tanda); simulator terhenti (lanjut dari file state).
- Batas modul: `analytics` (API) tidak bergantung pada modul lain; ringkasan "perlu perhatian" & strip memakai facade masing-masing modul lewat satu `WorkspaceSummaryService` di `core`.
