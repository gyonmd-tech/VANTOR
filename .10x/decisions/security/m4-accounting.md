# Security — M4 Accounting (2026-11-10)
- Izin baru per area (laporan, COA, jurnal manual, AP, pembayaran, kas, periode); Staf Keuangan tidak bisa melihat laporan (403), Purchasing tidak bisa membuat pembayaran (403), Akuntan tidak bisa menutup periode (403) — diuji integration.
- Pembuat tidak bisa menyetujui dokumennya sendiri (mesin approval CORE-R04); pembayaran, bukti kas ≥ 5 jt, dan jurnal manual lewat approval.
- Rekening kas dicek terhadap akses cabang pengguna.
- Buku besar append-only (trigger), seimbang (trigger), tidak bisa masuk periode tertutup (trigger) — penjagaan di DB selain di domain.
- Alokasi pembayaran mengunci `ap_items` (`FOR UPDATE`) dan memperhitungkan pembayaran yang masih menunggu approval → tidak bisa membayar dua kali.
- Ekspor CSV menetralkan formula injection (sebagian menutup TD-14 untuk laporan keuangan).
- Kredensial demo dibaca `seed-accounting` dan E2E dari `.env`, tidak ada di kode.
