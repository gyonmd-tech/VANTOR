# Architect — M1b (2026-11-09)
- **Modul:** `core/products` diperluas (kategori, merek, satuan, barcode, importer produk); `core/partners` (mitra, profil, alamat, importer); `core/pricing` (daftar harga, item, `PricingFacade.resolve`, importer harga); `core/datahub` (unggah, parse, job, template, ekspor).
- **Shared kernel:** `platform/datahub` berisi antarmuka `DataImporter` + `DataHubRegistry`; modul mendaftarkan importer di `onModuleInit` (pola outbox handler) → Data Hub tidak mengimpor modul lain (ADR-011).
- **Migrasi data:** satu migrasi SQL berurutan: buat tabel → isi kategori dari teks lama → satuan dasar → barcode → harga retail → hapus kolom lama.
- **ADR:** 011 (Data Hub), 012 (harga bertanggal).
