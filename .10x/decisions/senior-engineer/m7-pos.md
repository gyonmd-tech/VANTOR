# Senior Engineer — M7 (2026-11-12)
- **Struk:** satu transaksi: client_ops (idempoten) → hitung ulang harga & promo di server (klien hanya kirim produk/satuan/qty/diskon/override) → validasi pembayaran → InventoryFacade.issue (lokasi jual, FEFO, boleh minus, journal SUMMARY) → simpan struk/baris/pembayaran → voucher use (lock `FOR UPDATE`) → bila bon: SalesFacade.createPosInvoice dalam transaksi yang sama.
- **Harga dari server** mencegah klien mengubah harga; total klien dibandingkan → beda > Rp 1 → 409 `POS_PRICE_CHANGED` (layar memuat ulang harga).
- **Override:** verifikasi PIN di server (argon2), simpan `overrides` dengan konteks; token override sekali pakai berlaku 2 menit untuk aksi berikutnya.
- **Tutup sesi:** hitung nilai seharusnya dari kejadian sesi; jurnal ringkas via postDocument (sumber `pos-session:<id>`), HPP dari movement sesi; status CLOSED/VERIFIED.
- **Urutan lock:** terminal_day → drawer_session → voucher → saldo stok (produk, lokasi, batch).
- **Bagian rawan:** pembulatan PPN per struk vs ringkasan sesi (jumlahkan per struk, bukan hitung ulang), HPP struk minus stok, retur dari struk sesi lain/hari lain (masuk sesi saat retur), bon + pembayaran sebagian, performa scan (< 150 ms: katalog toko di-cache di klien).
