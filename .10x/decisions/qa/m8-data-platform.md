# QA — M8 Data Platform, Analitik & Ruang kerja (2026-11-16)
- Unit: jam simulasi (header diabaikan di produksi/tanpa izin/flag mati), ruang kerja (izin → ruang kerja, tujuan masuk, `next` relatif), contracts analitik.
- Integration `m8.int.ts` (6): jam simulasi untuk akun simulator saja; usulan min/max (kirim, ganti, setujui, tolak, kedaluwarsa, audit); **zona waktu sesi DB = UTC** (instan tersimpan = instan dikirim). Seluruh suite 145 lulus; M4 "replay kedua" diberi batas 180 dtk.
- E2E: `m8-workspaces`, `m8-analytics` + semua spesifikasi lama (pola setelah masuk dilonggarkan untuk `/start`).
- Pytest 27 (kalender, aktor, harga kasir = pos-core lewat proses Node, forecast). dbt 49/49 di `vantor_demo` (`--vars {app_ts_fix_hours: 7}`).
- Run demo: ± 2 bulan (keputusan pemilik), tutup buku Nov & Des lulus; review `reviews/2026-11-16-m8-review.md`.
