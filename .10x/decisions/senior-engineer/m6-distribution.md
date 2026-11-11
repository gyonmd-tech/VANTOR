# Senior Engineer — M6 (2026-11-11)
- **Pick → STAGING:** lock saldo `FOR UPDATE` urut (produk, batch, lokasi); movement PCK internal (nilai sama, tanpa jurnal); perbarui `sales.so_reservations` lokasi → STAGING supaya `issueReserved` M5 tetap dipakai saat berangkat.
- **Ganti batch:** release pick lama + reserve batch baru (cek ED & tersedia) dalam satu transaksi; simpan jejak (batch lama/baru, alasan).
- **Berangkat:** satu transaksi: stop DELIVERY → SalesFacade.departDelivery (dari STAGING), TRANSFER → InventoryFacade.shipTransfer, uang jalan → postDocument. Urutan lock tetap (trip → DO menurut id).
- **Konfirmasi:** sisip offline_ops dulu (idempoten) → SalesFacade.confirmDelivery (faktur) → bila COD/tagihan: RCV kolektor karyawan dalam transaksi yang sama.
- **Tutup trip:** hitung di domain; postDocument untuk biaya & setoran; status SETTLED; event.
- **Bagian rawan:** regresi DO M5 tanpa trip, deadlock pick vs SO baru, idempotensi + lampiran di antrean, pembulatan COD (total faktur + PPN), sopir tanpa akun (hanya Dispatcher).
