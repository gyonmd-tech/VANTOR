# Security — M5 (2026-11-11)
- SAL-R09: salesman hanya melihat & mengelola pelanggannya (SO, surat jalan, faktur, piutang, retur, tagihan lapangan) — diuji 403 untuk salesman lain.
- Diskon di atas wewenang tidak bisa lolos: dihitung di server per peran, bukan dari klien; approval oleh Manajer Penjualan (pembuat tidak menyetujui sendiri).
- Uang lapangan tidak pernah langsung ke rekening kantor: Kas Salesman per orang → setoran dengan selisih berjejak (alasan wajib, audit).
- Giro tidak menambah saldo bank sampai dicairkan; pencairan hanya sekali (409).
- Izin baru: `sales.order.view|manage`, `sales.delivery.manage`, `sales.receipt.manage`, `sales.collection.create`, `sales.return.manage`, `sales.ar.view`, `core.promo.manage`.
- Kredensial demo baru (manajer.sales, admin.sales, salesman.1/2) hanya lewat `SEED_DEMO_PASSWORD` di `.env`.
