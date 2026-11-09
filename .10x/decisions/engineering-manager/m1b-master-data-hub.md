# EM — M1b (2026-11-09)
1. Skema + migrasi data (kategori, merek, satuan, barcode, mitra, alamat, daftar harga, import_jobs) + seed daftar harga
2. Kontrak Zod (katalog, mitra, harga, data hub) + test round-trip
3. API katalog (kategori/merek, satuan, barcode; produk diperbarui) + test
4. API mitra & alamat + test
5. API harga (CRUD item, resolusi) + unit test resolusi + integration
6. Platform datahub + modul datahub (parse xlsx/csv, job, template, ekspor) + importer produk/mitra/alamat/harga + test
7. Web: produk (kategori/merek, satuan & barcode, harga), master kategori & merek, mitra + alamat
8. Web: daftar harga (berlaku & terjadwal, jadwalkan harga)
9. Web: Data Hub (impor dengan pratinjau, ekspor, riwayat)
10. Python: generator data dummy → Excel → impor lewat API
11. E2E, verifikasi browser (desktop & HP), state, rilis v0.2.0
