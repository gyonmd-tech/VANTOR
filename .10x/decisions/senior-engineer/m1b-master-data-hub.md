# Senior Engineer — M1b (2026-11-09)
- **Migrasi produk:** `prisma migrate dev --create-only`, lalu sisipkan SQL data (INSERT … SELECT DISTINCT kategori; satuan dasar; barcode; harga retail) sebelum DROP COLUMN.
- **Resolusi harga:** SQL `DISTINCT ON (branch_id, min_qty) … WHERE valid_from <= $date ORDER BY branch_id, min_qty, valid_from DESC`, lalu fungsi domain murni memilih cabang vs umum & tingkat qty.
- **Harga retail di daftar produk:** subquery lateral ke item RETAIL (satuan dasar, semua cabang, min 1) yang berlaku hari ini.
- **Parse:** exceljs `worksheet.getRow(i).getCell(j).text` (teks tampilan) agar barcode/kode tidak jadi angka; CSV dengan deteksi `;`.
- **Commit:** kunci job `FOR UPDATE`, status harus PREVIEWED dan milik perusahaan; rencana ulang dibandingkan per baris (aksi).
