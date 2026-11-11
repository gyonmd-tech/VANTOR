# EM — M6 (2026-11-11)
1. Schema `distribution` + vehicles/employees/cod + migrasi; kontrak; izin/peran/pengaturan/penomoran/approval/akun seed
2. Domain murni + unit test (pick, kapasitas, status, COD, settlement)
3. Master armada & kru (API + web), atribut COD pelanggan, SO COD tanpa cek limit
4. Inventory facade: moveReserved, swapReservation, transfer siap kirim/ship + regresi reservasi M5
5. Pick list: buat, ambil/ganti/kurang, batal, cetak + web (HP gudang)
6. Trip: buat, drop (4 jenis), urutan, kapasitas, berangkat (satu transaksi + uang jalan), pulang (RTW, gagal otomatis)
7. Konfirmasi drop + lampiran + COD/tagihan (RCV kolektor karyawan) + offline_ops idempoten & Perlu dicek
8. Biaya + approval + Tutup trip (settlement + jurnal) + checklist Kas Sopir
9. Halaman `/driver` (HP) + antrean offline
10. Laporan & strip dashboard; menu Distribusi
11. Integration + E2E + `seed-distribution`, state & rilis v0.7.0
