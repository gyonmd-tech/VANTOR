# Staff Engineer — M7 (2026-11-12)
- Domain murni + unit test: total struk (harga × qty − diskon − promo, PPN termasuk/tidak sesuai pengaturan, pembulatan per struk), kembalian, alokasi pembayaran campuran & voucher, batas diskon/PIN, aturan bon, nilai laci seharusnya (POS-R13), MDR & selisih pencairan, retur/tukar (qty sisa, nilai refund), ringkasan jurnal sesi.
- Izin: `pos.sale.create`, `pos.session.manage`, `pos.override.approve`, `pos.terminal.manage`, `pos.cash.manage`, `pos.report.view`, `pos.settlement.manage`, `pos.provider.manage`.
- Pengaturan `pos`: maxDiscountCashier 5, maxDiscountHead 10, drawerVarianceMax 50000, cashDropAt 3000000, returnPinFrom 100000, returnDays 7, voucherDays 90, creditTolerancePct 10.
- Penomoran: POS (per terminal: `<terminal>-<yymmdd>-<urut>`), PRN, VCH, DEP-toko, STL.
- Kode error `POS_*`; uang numeric(18,2); qty numeric(18,4); semua tulisan menerima `clientId`.
- Web: route `/pos` (layout layar penuh tanpa sidebar), `features/pos/` (cart store, keyboard map, receipt renderer, devices/), menu Toko & Keuangan.
