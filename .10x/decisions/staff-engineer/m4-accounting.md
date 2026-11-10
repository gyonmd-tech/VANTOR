# Staff Engineer — M4 (2026-11-10)
- Domain murni + unit test: aturan posting per event, keseimbangan, pengalihan periode, alokasi pembayaran, laporan (pengelompokan tipe akun, saldo normal).
- Uang `numeric(18,2)`; semua perhitungan lewat `Money` (domain-kit).
- Izin: `accounting.report.view`, `accounting.coa.manage`, `accounting.journal.manage`, `accounting.ap.view`, `accounting.payment.manage`, `accounting.cash.manage`, `accounting.period.manage`.
- Peran baru ACCOUNTANT, FINANCE_STAFF; user demo `akuntan`, `staf.keuangan`.
- Doc type approval baru: PAY, CB. Format nomor baru: CB, JU.
- Kode error: `ACC_PERIOD_CLOSED`, `ACC_UNBALANCED`, `ACC_ACCOUNT_NOT_POSTABLE`, `ACC_MAPPING_MISSING`, `ACC_OVER_ALLOCATION`, `ACC_*_NOT_FOUND`, `ACC_*_CONFLICT`.
