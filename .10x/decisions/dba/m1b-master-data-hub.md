# DBA — M1b (2026-11-09)
- **Tabel baru:** categories, brands, product_uoms, barcodes, partners, customer_profiles, supplier_profiles, partner_addresses, price_lists, price_list_items, import_jobs.
- **Kunci & indeks:** `barcodes (company_id, code)` unik; `product_uoms (product_id, uom_code)` unik; `partner_addresses (partner_id, label)` unik; `price_list_items` unik (daftar, produk, satuan, cabang, min_qty, valid_from) + indeks (product_id, price_list_id, valid_from); `import_jobs (company_id, created_at desc)`.
- **Cabang "semua":** nil UUID (NULL tidak bisa masuk kunci unik).
- **Volume dummy:** 814 produk, 2.147 satuan, 2.133 barcode, 312 mitra, 372 alamat, 4.448 harga — query daftar harga & daftar produk tetap < 1 detik di dev.
- **Catatan:** `pg_stat_user_tables` di Analitik Sistem kini menampilkan tabel M1b.
