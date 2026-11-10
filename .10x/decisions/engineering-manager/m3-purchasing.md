# EM — M3 (2026-11-10)
1. Schema `purchasing` + migrasi (+ kolom toleransi supplier); kontrak Zod purchasing
2. Domain murni + unit test (harga, PPN, toleransi, 3-way match, status)
3. PR (manual & dari "perlu dipesan") + API
4. PO: buat/ubah draft, gabung PR, harga beli terakhir, approval (event), tutup, cetak
5. GR: terima sebagian, bonus, ditolak, karantina, batch/ED → `InventoryFacade.receive`
6. Retur pembelian → `InventoryFacade.issueExact` + approval PRT
7. Tagihan supplier: gabungan GR, 3-way match, approval PI, jatuh tempo
8. Laporan (PO outstanding, jatuh tempo, riwayat harga) + widget dashboard Purchasing
9. Web: PR, PO (+ cetak), GR (HP + scan), retur, tagihan; menu Purchasing aktif
10. Seed izin/peran/format/aturan, data dummy pembelian (Python), integration + E2E, state, rilis v0.4.0
