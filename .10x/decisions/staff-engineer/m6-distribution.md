# Staff Engineer — M6 (2026-11-11)
- Domain murni + unit test: urutan pick per rak, validasi ganti batch (DST-R02), muatan vs kapasitas, mesin status pick/trip/stop, aturan COD (DST-R07), wajib setor & selisih (DST-R11).
- Izin: `core.vehicle.manage`, `core.employee.manage`, `distribution.picklist.view|manage`, `distribution.trip.view|manage|drive|settle`, `distribution.report.view`. Peran baru DISPATCHER, DRIVER.
- Pengaturan `distribution.expense_approval_min` (500000). Penomoran PCK, TRP, STL.
- Lampiran: pola foto profil (data URL dikompres di browser, magic bytes, foto ≤ 400 KB, TTD ≤ 100 KB), endpoint dengan cek akses + `nosniff`.
- Kode error `DST_*`; uang numeric(18,2), qty numeric(18,4), GPS numeric(9,6) + akurasi meter.
- Web: route `/driver` (layout HP tanpa sidebar), antrean IndexedDB di `features/driver/queue.ts`.
