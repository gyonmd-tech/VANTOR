# Staff Engineer — M1b (2026-11-09)
- Importer: `columns` (header Indonesia, contoh, catatan), `rowSchema` (Zod, sel teks), `plan(tx, actor, rows)` → aksi per baris + error + perubahan, `apply(tx, actor, rows)`, `export(actor)`.
- Ya/tidak di file: `ya|y|true|1` / `tidak|t|false|0|kosong`. Tanggal: `YYYY-MM-DD` atau tanggal Excel asli. Angka: titik/koma desimal diterima, pemisah ribuan ditolak bila ambigu.
- Semua skema form baru masuk test round-trip (pelajaran M1a).
- Permission baru: `core.category.manage`, `core.partner.view|manage`, `core.price.view|manage`, `core.datahub.import|export`.
