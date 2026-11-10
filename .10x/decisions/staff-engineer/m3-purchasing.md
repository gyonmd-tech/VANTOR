# Staff Engineer — M3 (2026-11-10)
- Domain murni (unit test): harga bersih bertingkat, total baris & dokumen + PPN (inklusif/eksklusif, PKP/non-PKP), harga pokok per satuan dasar, batas terima dengan toleransi, qty boleh ditagih, 3-way match per baris, status PR/PO/GR/PRT/PI, jatuh tempo.
- Izin: `purchasing.request.create`, `purchasing.order.view`, `purchasing.order.manage`, `purchasing.receipt.create`, `purchasing.return.manage`, `purchasing.invoice.manage`.
- Nomor: PR, PO, GR, PI (sudah ada), **PRT** (format baru di seed). Aturan approval baru di seed: PI L1 Manajer Keuangan (hanya untuk tagihan tidak cocok).
- Kolom baru core: `supplier_profiles.over_receipt_pct` (+ Data Hub mitra kolom `toleransi_lebih_kirim`).
- Uang `numeric(18,2)`, harga bersih & harga pokok `numeric(18,4)`, qty `numeric(18,4)`.
