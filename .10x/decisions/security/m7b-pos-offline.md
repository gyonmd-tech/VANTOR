# Security — M7b POS offline (2026-11-13)
- **Tanpa cookie, tetap terautentikasi:** `/pos/offline-pack` & `/pos/sync` hanya untuk perangkat aktif (token sha256); terminal dicabut → 403 → perangkat menghapus paket, antrean, struk lokal.
- **Identitas per kejadian (ADR-028 §7):** setiap kejadian ditandatangani HMAC-SHA256 dengan kunci orang yang mengetik PIN; kunci acak per paket per orang, disegel AES-GCM dengan keluaran argon2id PIN yang sama dengan hash server. Perangkat tidak menyimpan hash PIN maupun kata sandi; kunci terbuka hanya di memori (restart = PIN lagi). Kasir yang login tidak bisa memalsukan kejadian kasir atau Kepala Toko lain (diuji: REJECTED).
- **Override offline (POS-R21):** tanda tangan penyetuju diperiksa; izin & akses cabang penyetuju dicek saat diterima; PIN yang diganti sejak paket dibuat → PIN_INVALID (transaksi tetap tercatat, tidak pernah dibatalkan otomatis).
- **Brute force PIN offline:** 5 salah → kunci 15 menit di perangkat; risiko sisa: penyerang dengan salinan IndexedDB bisa mencoba 10^6 PIN terhadap tag AES-GCM (argon2 m=19 MiB memperlambat) — dibatasi umur paket 24 jam & hanya pengguna toko itu.
- **Data di perangkat:** katalog & harga ritel, nama/username pengguna toko, struk terminal 7 hari; tanpa data pelanggan grosir (bon & grosir online saja).
- **Nomor & harga:** nomor di luar jatah dan selisih harga dilaporkan; angka struk tidak diubah server.
- **Service worker:** scope `/pos`, tidak pernah meng-cache `/api`, file SW `no-store` + CSP sempit.
- **Audit:** buka/tutup hari & sesi, struk, retur, uang laci dengan tanda `offline`; penyelesaian Perlu dicek (`RESOLVE_SYNC_ISSUE`).
