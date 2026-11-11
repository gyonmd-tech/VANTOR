# Staff Engineer — M5 (2026-11-11)
- Domain murni + unit test: harga terbaik (pakai `resolvePrice`), promo (BONUS berlipat, DISCOUNT, satu terbaik per baris), total SO/faktur + PPN, eksposur & alasan approval, sisa SO/DO, alokasi faktur tertua, saldo setoran, aturan posting penjualan.
- Izin: `sales.order.view|manage`, `sales.delivery.manage`, `sales.receipt.manage`, `sales.collection.create`, `sales.return.manage`, `sales.ar.view`, `core.promo.manage`.
- Pengaturan baru: `sales.max_discount_salesman` (2), `sales.max_discount_admin` (5).
- Akun baru: 1-1160 Kas Salesman (induk), 1-1250 Giro Diterima; rekening kas sistem GIRO. Kunci pemetaan baru: AR, SALES_WHOLESALE, SALES_RETURN, VAT_OUT, COGS, CASH_VARIANCE.
- Kode error `SAL_*`; uang numeric(18,2), qty numeric(18,4).
