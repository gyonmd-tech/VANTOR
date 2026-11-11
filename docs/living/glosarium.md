# Glosarium

**Dokumen hidup.** Satu istilah bisnis = satu nama di kode. Tambahkan istilah baru di sini **sebelum** dipakai di kode.

| Istilah Indonesia | Istilah di kode | Singkatan dokumen | Arti |
|---|---|---|---|
| Permintaan Pembelian | `PurchaseRequest` | PR | Permintaan internal untuk membeli barang |
| Pesanan Pembelian | `PurchaseOrder` | PO | Pesanan resmi ke pabrik/supplier |
| Penerimaan Barang | `GoodsReceipt` | GR | Pencatatan barang yang datang dari supplier |
| Tagihan Supplier | `SupplierInvoice` | PI | Invoice dari supplier yang harus dibayar |
| Pembayaran Supplier | `SupplierPayment` | PAY | Pembayaran utang ke supplier |
| Retur Pembelian | `PurchaseReturn` | PRT | Pengembalian barang ke supplier |
| Diskon Bertingkat | `disc1..disc3` | – | Diskon berurutan per baris PO (10 + 5 = 14,5%) |
| Barang Bonus | `bonusQty` | – | Barang gratis dari pabrik; masuk stok dengan harga 0 |
| Toleransi Lebih-kirim | `overReceiptPct` | – | Persen kelebihan kirim yang boleh diterima per supplier |
| Rak Karantina | `QUARANTINE` | – | Rak untuk barang rusak yang menunggu retur/penyesuaian |
| Pencocokan 3 Arah | 3-way match | – | Tagihan dicocokkan dengan PO dan GR per baris |
| Pesanan Penjualan | `SalesOrder` | SO | Pesanan dari pelanggan grosir |
| Daftar Ambil | `PickList` | PCK | Instruksi gudang untuk mengambil barang dari rak |
| Surat Jalan | `DeliveryOrder` | DO | Dokumen pengiriman barang ke pelanggan |
| Perjalanan Kirim | `Trip` | TRP | Satu keberangkatan armada dengan beberapa titik antar |
| Titik Antar | `TripStop` | – | Satu pelanggan tujuan dalam trip |
| Bukti Terima | `ProofOfDelivery` (POD) | – | Foto/nama penerima sebagai bukti barang diterima |
| Faktur Penjualan | `SalesInvoice` | SI | Tagihan ke pelanggan |
| Pelunasan | `CustomerReceipt` | RCV | Pembayaran dari pelanggan |
| Retur Penjualan | `SalesReturn` | SRT | Barang dikembalikan pelanggan |
| Transaksi Kasir | `PosSale` | POS | Penjualan retail di kasir |
| Shift Kasir | `PosShift` | SHF | Periode kerja kasir dari buka sampai tutup |
| Setoran | `CashDeposit` | DEP | Penyetoran uang toko ke bank/pusat |
| Transfer Stok | `StockTransfer` | TRF | Perpindahan stok antar gudang |
| Stock Opname | `StockCount` | CNT | Penghitungan fisik stok |
| Penyesuaian Stok | `StockAdjustment` | ADJ | Koreksi stok hasil opname/rusak/hilang |
| Buku Stok | `StockMovement` (ledger) | – | Catatan setiap pergerakan stok (tidak pernah diubah) |
| Saldo Stok | `StockBalance` | – | Jumlah stok saat ini per produk × lokasi × batch |
| Stok Dipesan | `reserved` | – | Stok yang sudah dialokasikan ke SO tapi belum keluar |
| Stok Tersedia | `available` | – | Saldo − dipesan |
| Batch / Lot | `Batch` | – | Kelompok barang dengan tanggal kedaluwarsa sama |
| Kedaluwarsa | `expiryDate` | ED | Tanggal kedaluwarsa |
| FEFO | `FEFO` | – | First Expired, First Out |
| Dalam Perjalanan | `TRANSIT` (lokasi) | – | Rak sistem di gudang tujuan berisi barang transfer yang sudah dikirim tapi belum diterima |
| Stok Awal | `OPENING` (movement) | – | Saldo pembuka per produk × rak × batch, diimpor lewat Data Hub |
| Kartu Stok | `stock card` | – | Daftar pergerakan satu produk dengan saldo berjalan |
| Pengecualian Stok | `exceptions` | – | Stok toko minus dan batch lewat ED yang masih ada |
| Kunci Rak | `LocationLock` | – | Rak yang sedang di-opname; menolak pergerakan stok |
| Satuan | `Uom` (Unit of Measure) | – | PCS, PAK, DUS |
| Satuan Dasar | `baseUom` | – | Satuan terkecil, tempat stok disimpan |
| Harga Pokok Rata-rata | `avgCost` (moving average) | – | HPP per unit metode rata-rata bergerak |
| HPP | `COGS` | – | Harga Pokok Penjualan |
| Daftar Harga | `PriceList` | – | RETAIL, GROSIR-1, GROSIR-2 |
| Titik Pesan Ulang | `reorderPoint` | ROP | Batas stok minimum yang memicu saran PR |
| Mitra | `Partner` | – | Supplier dan/atau pelanggan |
| Limit Kredit | `creditLimit` | – | Batas piutang maksimal pelanggan |
| Termin | `paymentTermDays` | – | Lama tempo pembayaran (hari) |
| Bagan Akun | `Account` (COA) | – | Daftar akun akuntansi |
| Jurnal | `JournalEntry` / `JournalLine` | JV | Catatan debit-kredit |
| Utang Belum Ditagih | `GRNI` | – | Goods Received Not Invoiced |
| Utang Usaha | `AccountsPayable` (AP) | – | Kewajiban ke supplier |
| Piutang Usaha | `AccountsReceivable` (AR) | – | Tagihan ke pelanggan |
| Periode Akuntansi | `FiscalPeriod` | – | Bulan akuntansi (buka/tutup) |
| Persetujuan | `Approval` | – | Proses setuju/tolak sesuai aturan |
| Cabang | `Branch` | – | Kantor/gudang/toko |
| Gudang | `Warehouse` | – | Tempat penyimpanan stok |
| Lokasi Rak | `Location` | – | Posisi di dalam gudang |
| Armada | `Vehicle` | – | Kendaraan pengiriman |
| Kotak Keluar Event | `OutboxEvent` | – | Event yang menunggu diproses (pola transactional outbox) |
| Pemetaan Akun | `AccountMapping` | – | Akun default per kunci posting (Persediaan, GRNI, Utang, PPN masukan, …) |
| Pemutar Ulang | replay | – | Membangun buku besar dari semua kejadian lama, tanggal asli, idempoten |
| Jurnal Dialihkan | `redirectedFrom` | – | Jurnal kejadian terlambat untuk periode tertutup, dicatat di periode terbuka berikutnya |
| Nota Debit | `DEBIT_NOTE` | – | Pengurang utang ke supplier dari retur barang yang sudah ditagih |
| Bukti Kas/Bank | `CashVoucher` | CB | Kas keluar, kas masuk, atau transfer antar rekening |
| Pembayaran Supplier | `SupplierPayment` | PAY | Pelunasan satu/beberapa tagihan supplier |
| Jurnal Otomatis | `JournalEntry` (AUTO) | JU | Jurnal yang dibuat mesin posting dari kejadian |
| Reservasi Stok | `SoReservation` / `qty_reserved` | – | Stok yang dipesan SO terkonfirmasi; tidak bisa dipakai dokumen lain |
| Surat Jalan | `Delivery` | DO | Dokumen pengiriman barang ke pelanggan |
| Faktur Penjualan | `SalesInvoice` | SI | Tagihan ke pelanggan dari qty yang diterima |
| Pelunasan Pelanggan | `CustomerReceipt` | RCV | Penerimaan uang dari pelanggan (transfer/tunai/giro) |
| Kas Salesman | `CashAccount` SALESMAN | – | Uang tagihan lapangan yang belum disetor |
| Setoran Salesman | `SalesmanDeposit` | DEP | Uang dari salesman yang diterima kantor |
| Giro Diterima | `CashAccount` GIRO | – | Giro pelanggan yang belum dicairkan |
| Nota Kredit | `CREDIT_NOTE` | – | Pengurang piutang dari retur penjualan |
| Promo | `Promotion` | – | Beli N gratis M atau diskon %, berlaku otomatis |
