# Security — M1b (2026-11-09)
| Kontrol | Status |
|---|---|
| Unggahan: ≤ 5 MB, 1 file, hanya .xlsx/.csv, di memori (tidak ke disk), ≤ 5.000 baris | ✅ |
| Sel dibaca sebagai teks lalu divalidasi Zod/parser; tidak ada formula yang dieksekusi | ✅ |
| Impor & ekspor digating `core.datahub.import/export`; kasir → 403 (integration) | ✅ |
| Job impor di-scope `company_id`; commit mengunci job & menolak status selain PREVIEWED / > 24 jam | ✅ |
| Semua impor diaudit (`IMPORT`) + event `core.DataImported` | ✅ |
| Harga riwayat tidak bisa diubah (CORE-R20) di API & impor | ✅ |
| Ekspor CSV memakai BOM + `;`; nilai yang diawali `= + - @` **belum** dinetralkan (risiko CSV injection saat dibuka di Excel) | ⚠️ TD-14 — tambahkan prefiks `'` saat ekspor sebelum dipakai di produksi |
