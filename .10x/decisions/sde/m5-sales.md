# SDE — M5 Sales Grosir + AR (2026-11-11)

## Dibangun
- Modul `sales` (schema `sales`): SO (harga daftar + harga terbaik per qty minimum, promo, diskon berbatas peran, cek kredit → approval SO satu kartu), reservasi FEFO per rak & batch, surat jalan (berangkat = stok keluar dari reservasi, konfirmasi terima/tolak → RTW ke staging), faktur otomatis + sub-ledger piutang, pelunasan kantor (transfer/tunai/giro) & tagihan lapangan salesman (Kas Salesman), setoran salesman (selisih → beban selisih kas), pencairan giro, retur dari faktur (approval → terima & periksa → nota kredit, offset ke faktur yang masih terbuka), laporan per pelanggan/salesman/produk, ringkasan dashboard.
- Inventory: `reserve/release/issueReserved/receiveAtCost/returnLocation`; alokasi FEFO memakai stok fisik − dipesan; CHECK `qty_reserved` di DB.
- Pricing: mesin promo bersama (`core.promotions`, BONUS & DISCOUNT, satu terbaik per baris).
- Accounting: aturan posting DO/RTW/SRT (stok ↔ HPP) & faktur/retur (piutang, penjualan, PPN keluaran); `AccountingFacade.postDocument/cashAccount/giroAccount/salesmanAccount`; butir checklist Piutang = sub-ledger.
- Partners: salesman per pelanggan (form & Data Hub kolom `salesman`). Pengaturan `sales` (batas diskon, hari tunggakan).
- Web: menu Penjualan (SO + editor HP dengan pratinjau langsung, detail, surat jalan + cetak, faktur + cetak, piutang & penagihan + giro, setoran, retur, promo, laporan), strip Penjualan di dashboard.
- Python `uv run seed-sales`: pelanggan dibagi ke 2 salesman, ± 34 SO→DO→faktur, pelunasan (transfer/giro/lapangan/sebagian), setoran (satu kurang Rp 5.000), 2 retur.

## Penyimpangan
- Tanggal faktur = tanggal konfirmasi terima (hari ini), bukan tanggal SO.
- Barang ditolak masuk kembali ke rak staging pada batch pick terakhir; qty kirim SO dikurangi sehingga bisa dikirim ulang (reservasi ditambah lagi saat berangkat).
- Retur penjualan memakai batch pick pertama surat jalan.
- Ekspor laporan penjualan berupa CSV (pola M4).

## Utang teknis
- TD-22: daftar retur/setoran memuat detail per baris (N+1 kecil) — cukup untuk prototipe.
- TD-23: harga dummy GROSIR baru berlaku sejak seed → SO dummy bertanggal hari ini.
- TD-24: SO terkonfirmasi lama tidak otomatis melepas reservasi (perlu ditutup manual).
