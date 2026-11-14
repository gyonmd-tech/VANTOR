# Security — M7c POS perangkat & kontrol (2026-11-14)
- **Layar pelanggan terpisah (POS-R29):** kode pemasangan 6 karakter, sekali pakai, 10 menit, disimpan sebagai hash; token layar acak 24 byte, disimpan sebagai hash, berlaku 30 hari, hanya bisa membaca snapshot terminal pasangannya. Token layar bukan token register (diuji: 401 di `/pos/context`). Terminal dicabut → pemasangan dihapus → 403.
- **Snapshot hanya dari register:** `POST /pos/display/snapshot` butuh header perangkat (terminal + token sha256), sama seperti sinkron offline. Isi snapshot = yang terlihat pembeli (nama barang, qty, total, kembalian) — tanpa data pelanggan.
- **Retur tanpa struk (POS-R27):** selalu PIN Kepala Toko (token override `RETURN` sekali pakai), batas nilai & jumlah per kasir per hari dicek di server dalam transaksi, refund hanya tunai/voucher, harga dari server (bukan dari klien). Semua masuk laporan kontrol & rincian dengan nama penyetuju.
- **Void tidak bisa dihapus (POS-R28):** tidak ada endpoint ubah/hapus; void offline ikut tanda tangan HMAC kasir yang mengetik PIN.
- **Perangkat USB/serial:** izin WebUSB/WebSerial diberikan per browser oleh pengguna (gesture); aplikasi hanya menulis byte ESC/POS ke printer & membaca baris berat dari timbangan — tidak ada akses perangkat lain.
- **Kamera:** `getUserMedia` hanya saat dialog Scan kamera terbuka; stream dihentikan saat ditutup; tidak ada gambar yang disimpan atau dikirim.
- **EDC:** hanya simulator; nomor kartu tidak pernah dimasukkan — yang disimpan hanya nomor referensi + 4 digit terakhir sebagai referensi pembayaran.
- **Laporan kontrol:** izin `pos.report.view` (Kepala Toko, Manajer Ops, keuangan); kasir 403 (diuji).
