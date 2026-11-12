# SDE — M6 Distribusi (2026-11-12)

## Dibangun
- Modul `distribution` (schema `distribution`): pick list (rencana dari reservasi → ambil ke STAGING, ganti batch/rak DST-R02, kurang, batal), trip (4 jenis drop: surat jalan, transfer toko, jemput retur, jemput PO; urutan; muatan vs kapasitas), berangkat satu transaksi (DO keluar dari STAGING, transfer SHIPPED, uang jalan dijurnal), konfirmasi drop (qty diterima, alasan, nama, foto, tanda tangan, GPS; `confirmed_via`), COD (bayar = total faktur dari server), tagihan sopir (RCV kolektor karyawan), biaya + approval `TRIP_EXPENSE`, pulang (drop tersisa → gagal, RTW), Tutup trip (settlement + jurnal), aksi lapangan idempoten per `client_op_id` + daftar "Perlu dicek", lampiran dengan cek magic bytes, laporan & ringkasan dashboard.
- Core: master armada & kru (`/vehicles`, `/employees`), atribut COD pelanggan, `products.weight_kg`.
- Inventory: `moveReserved`, `swapReservation`, `freeStock`, `batches`, `stagingLocation`, `transferBriefs`, `shipTransfer` (ship di dalam transaksi pemanggil); movement `PCK` tanpa jurnal.
- Sales: reservasi diikat ke baris surat jalan (`so_reservations.delivery_line_id`) dan ikut barang ke STAGING; `departTx/confirmTx/returnToWarehouseTx`; `SalesFacade` untuk distribusi (pick, trip, konfirmasi, RCV sopir, retur dijemput); SO pelanggan COD tanpa cek limit.
- Purchasing: tanda "dijemput armada" pada PO + `PurchasingFacade.pickupOrders`.
- Accounting: Kas Sopir per karyawan (1-1170.nn, `kind = DRIVER`), akun & kunci baru (Piutang Karyawan, Beban Pengiriman, Pendapatan Lain-lain), jenis jurnal `TRIP_ADVANCE`/`TRIP_SETTLEMENT`, butir checklist **Kas Sopir = uang di trip yang belum ditutup** (DST-R12).
- Web: menu Distribusi (Pick list — layar HP gudang dengan tombol besar + cetak, Trip pengiriman — form rencana, detail, konfirmasi atas nama sopir, biaya, Tutup trip, "Perlu dicek"; Armada & kru; Laporan), halaman `/driver` (tanpa sidebar, tombol besar, antrean IndexedDB `features/driver/queue.ts`, salinan trip di HP), strip Distribusi di dashboard, centang COD di form mitra, tombol "Dijemput armada" di PO, pengaturan batas biaya, akun sopir langsung ke `/driver` setelah masuk.
- Python `uv run seed-distribution`: ± 10 trip dua minggu (ganti batch, kurang, sebagian/ditolak, COD, tagihan, transfer, jemput retur, biaya disetujui/ditolak, setoran kurang), tiga trip dibiarkan terbuka untuk demo.

## Penyimpangan dari spec / rencana
- **Surat jalan wajib di-pick sebelum berangkat** juga untuk alur M5 tanpa trip (DST-R03) → tes M5, E2E M5, dan `seed-sales` mendapat langkah pick.
- **RTW ditunda** untuk surat jalan dalam trip: barang yang ditolak masuk STAGING saat trip RETURNED (bukan saat konfirmasi).
- **COD**: HP tidak mengirim nominal; server memakai total faktur (menghindari selisih pembulatan antara HP dan server).
- Pengaturan memakai kunci `distribution` → `expenseApprovalMin` (pola kunci objek seperti `sales`), bukan `distribution.expense_approval_min`.
- Master armada/kru dilihat dengan izin `core.branch.view` (izin `manage` terpisah sesuai spec).
- Biaya sah melebihi uang jalan + tagihan tunai → kantor mengganti sopir (kredit rekening kantor), tidak dihitung "lebih".
- Giro yang ditagih sopir langsung ke rekening Giro Diterima (ADR-024 §5); fisik giro diserahkan saat Tutup trip.
- Transfer dalam trip memakai alokasi FEFO saat berangkat (tidak lewat pick list).

## Utang teknis
- TD-25: daftar trip memuat detail dokumen tiap baris (cukup untuk prototipe; ringkas bila data membesar).
- TD-26: berat produk (`weight_kg`) belum ada di form produk — muatan kg baru terisi lewat data/SQL.
- TD-27: `offline_ops` dan lampiran belum dibersihkan otomatis (> 90 hari, ADR-023).
- TD-28: halaman `/driver` butuh sinyal untuk dibuka pertama kali (tanpa service worker, ADR-023); antrean bekerja selama halaman terbuka.
- TD-29: jemput retur/PO hanya mencatat qty & foto; penerimaan gudang tetap manual di dokumen asalnya.
