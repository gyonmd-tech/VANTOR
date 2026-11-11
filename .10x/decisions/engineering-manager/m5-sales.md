# EM — M5 (2026-11-11)
1. Schema `sales` + promotions + salesman_id + migrasi; kontrak; izin/peran/pengaturan/format/approval/akun seed
2. Domain murni + unit test (harga, promo, kredit, alokasi, posting)
3. Inventory: reservasi (reserve/release/issueReserved, alokasi memperhitungkan dipesan, CHECK) + regresi M2/M3
4. Promo (CRUD + engine) di pricing
5. SO: buat/ubah/ajukan (harga, promo, diskon, kredit → approval), konfirmasi + reservasi, tutup/batal
6. DO: buat, berangkat (issueReserved), konfirmasi terima/tolak (RTW) → faktur + AR + event
7. Posting penjualan di accounting (DO/RTW → HPP, faktur, retur) + checklist piutang
8. Pelunasan (kantor/giro/salesman) + setoran + giro jatuh tempo
9. Retur penjualan (approval → terima & periksa → posting + nota kredit)
10. Laporan & ringkasan; web menu Penjualan + dashboard
11. Integration + E2E + `seed-sales`, state & rilis v0.6.0
