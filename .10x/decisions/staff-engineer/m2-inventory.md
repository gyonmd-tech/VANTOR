# Staff Engineer — M2 (2026-11-09)
- Domain murni (unit test): `allocateFefo`, `movingAverage`, `assertBalanceAllowed`, mesin status transfer & opname, perhitungan selisih.
- Izin baru: `inventory.stock.view`, `inventory.stock.view_cost`, `inventory.transfer.request`, `inventory.transfer.manage`, `inventory.transfer.receive`, `inventory.count.manage`, `inventory.adjustment.create`, `inventory.reorder.manage`.
- Cakupan cabang: semua dokumen stok dicek `canAccessBranch` terhadap cabang gudang terkait.
- Nomor dokumen: TRF, ADJ, CNT (format baru CNT di seed).
- Qty `numeric(18,4)` dalam satuan dasar; nilai = qty × avg cost (4 desimal), dibulatkan 2 desimal untuk tampilan/approval.
