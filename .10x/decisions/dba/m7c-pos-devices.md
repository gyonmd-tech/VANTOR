# DBA — M7c POS perangkat & kontrol (2026-11-14)
- Migrasi `20261114090000_m7c_pos_devices`: `pos.voids` (append-only, `client_id` unik, CHECK jenis LINE/QTY/CART), `pos.drawer_events` (CHECK alasan SALE/CASH_MOVE/RETURN/TEST), `pos.display_pairings` (hash kode & token, kedaluwarsa); kolom `products.sold_by_weight`, `sale_lines.weight_source` (CHECK SCALE/MANUAL/BARCODE atau null), `returns.no_receipt`, `returns.sale_id` & `return_lines.sale_line_id` boleh null, `terminals.device_profile` (jsonb).
- CHECK `returns_no_receipt_chk`: `no_receipt = (sale_id IS NULL)` — retur tanpa struk tidak bisa tercampur dengan retur berstruk.
- Void dicatat `createMany … skipDuplicates` lewat `client_id`: kiriman ulang (timeout, sinkron ulang) tidak menggandakan.
- Laporan kontrol dihitung saat dibaca dari sesi dalam rentang tanggal (bukan tabel ringkasan); cukup untuk 3 toko × 14 hari. Bila data bertahun-tahun, tambahkan ringkasan harian per kasir (dbt M8).
- Harga retur tanpa struk: `MIN(net_price)` 30 hari per toko & produk & satuan — memakai index `sale_lines(sale_id)` + filter `sales(branch_id, sale_date)` yang sudah ada.
