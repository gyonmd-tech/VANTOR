# Engineering Manager — M8 Data Platform, Analitik & Ruang kerja (2026-11-14)

Spec `specs/2026-11-14-m8-data-platform-design.md` · ADR-030, 031, 032 · branch `feat/m8-data-platform` · satu rilis v0.9.0 (± 5–6 minggu).

## Tugas (berurutan)
1. **Jam simulasi**: `platform/clock` + middleware + izin `sim.clock` + akun `simulator` (seed dev); ganti tanggal bisnis di semua modul ke `Clock`; aturan lint `new Date()` untuk tanggal bisnis; unit + integration (header diabaikan; dokumen mundur → jurnal & periode benar; bulan tertutup ditolak)
2. **Simulator inti**: kalender, konfigurasi `smd.yaml`, klien API + `clientId` deterministik + file state, aktor purchasing/gudang/keuangan; `--profile small`; pytest
3. **Simulator penjualan**: aktor sales (pola pelanggan, Pareto), distribusi, kasir (port harga `pos-core` + batch sinkron), kejadian buruk, tutup periode; uji asap `--profile small` di DB tes
4. **dbt**: proyek, role `analytics_ro`, staging/intermediate/marts (12), uji + rekonsiliasi, `refresh_log`, `uv run dbt build` di akhir `sim`
5. **Ruang kerja**: definisi di contracts, `user_preferences`, `GET /me/workspaces` + ringkasan per ruang kerja, halaman `/start`, sidebar per ruang kerja + pindah, alur masuk; unit + integration + E2E
6. **Strip ringkasan**: komponen `SummaryStrip` + endpoint tren kecil dari mart; pasang di PR, PO, tagihan supplier, SO, faktur, trip, stok, transfer, sesi kasir; kartu tren beranda
7. **Modul API `analytics` + 5 halaman Analitik** (izin `analytics.*.view`, filter, `refreshedAt`, CSV); E2E
8. **Forecast & usulan min/max**: Python forecast + backtest, `inventory.reorder_proposals`, `POST /inventory/reorder-proposals`, persetujuan per baris/massal + audit, kartu di Analitik › Stok; pytest + integration + E2E
9. **Run penuh 12 bulan** di DB dev (ukur durasi & volume), perbaikan performa yang ditemukan
10. **Docs & rilis**: CHANGELOG 0.9.0, ROADMAP, README (sim, dbt), keputusan sde/dba/security/qa, review, status/handoff; tanya pemilik sebelum merge/tag/push

## Risiko
- Refactor jam di ± 59 file (tugas 1) — paling berisiko; dikerjakan pertama, ditutup dengan seluruh integration lulus.
- Waktu run penuh — diukur di tugas 3 dengan profil kecil; bila > 8 jam, batch & paralelisme dinaikkan sebelum tugas 9.
- Port harga kasir ke Python harus sama persis dengan `pos-core` — uji pasangan (Python vs `/pos/sales/preview`) pada keranjang acak.
