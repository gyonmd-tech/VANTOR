# Senior Engineer — M5 (2026-11-11)
- **Reservasi:** alokasi FEFO pakai `qty_on_hand - qty_reserved`; `reserve` mengunci saldo (`FOR UPDATE`) dan menambah reserved; picks disimpan per baris SO; `issueReserved` mengurangi reserved & on-hand bersama (movement DO).
- **SO ajukan:** hitung alasan approval (limit, tunggakan, diskon) di domain; tanpa alasan → langsung CONFIRMED + reserve dalam satu transaksi; dengan alasan → ApprovalFacade.submit(SO) dengan ringkasan alasan; disetujui → handler confirm + reserve (gagal stok → SO kembali DRAFT dengan catatan).
- **Faktur:** dibuat di transaksi konfirmasi DO; harga per satuan = harga akhir SO; nilai HPP diambil dari stok (event DO).
- **Pelunasan:** lock ar_items `FOR UPDATE`; alokasi tertua dulu; jurnal via AccountingFacade.postDocument (LedgerService).
- **Bagian rawan:** urutan lock (SO → saldo stok), pembulatan PPN per faktur, konkurensi dua DO dari SO yang sama, regresi alokasi FEFO M2/M3.
