# Senior Engineer — M3 (2026-11-10)
- **Harga beli terakhir:** query baris GR terakhir (supplier, produk, satuan) → harga bersih; fallback harga PO terakhir; fallback kosong.
- **Gabung PR:** baris PR terbuka dipilih → dikelompokkan per supplier pilihan → satu PO per supplier; baris PO menyimpan `pr_line_id`; status PR dihitung dari qty yang sudah masuk PO.
- **GR posting:** satu transaksi: lock PO (`FOR UPDATE`), cek batas toleransi per baris, `InventoryFacade.receive` (baris berbayar dengan harga pokok, bonus berbiaya 0, karantina ke rak QUARANTINE), update qty diterima PO, status PO, event `purchasing.GoodsReceived`.
- **Retur:** `InventoryFacade.issueExact(rak, batch, qty)` — gudang tetap tidak boleh minus (INV-R01).
- **Tagihan:** lock baris GR yang ditagih (`FOR UPDATE`) agar dua tagihan tidak menagih qty yang sama.
- **Bagian rawan:** pembulatan PPN & diskon (uji dengan angka faktur nyata), konkurensi GR ganda pada PO yang sama.
