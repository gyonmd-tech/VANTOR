# 03 — Katalog Modul

**Status:** Review · **Versi:** 1.0 · **Tanggal:** 2026-11-08 · **Pemilik:** Product Manager + Architect

> Daftar semua modul Sinergi ERP: apa isinya di v1, apa yang ditunda, dan bagaimana modul saling bergantung. Detail tiap modul ada di `docs/modules/<modul>.md`.

---

## 1. Peta modul

```mermaid
flowchart TB
    subgraph CORE[Core Platform]
        ID[Identity & Akses]
        ORG[Organisasi & Lokasi]
        MD[Master Data<br/>Produk · Partner · Harga]
        WF[Approval Workflow]
        NUM[Penomoran Dokumen]
        AUD[Audit Log]
        NTF[Notifikasi]
    end
    INV[Inventory / Warehouse]
    PUR[Purchasing]
    SAL[Sales Grosir]
    POS[POS Kasir]
    DST[Distribusi]
    ACC[Accounting]
    DATA[Data Platform · Python]
    OFC[AI Office 3D]

    PUR --> INV
    SAL --> INV
    POS --> INV
    DST --> SAL
    DST --> INV
    INV -.event.-> ACC
    PUR -.event.-> ACC
    SAL -.event.-> ACC
    POS -.event.-> ACC
    CORE --- INV & PUR & SAL & POS & DST & ACC
    ACC & INV & SAL & POS --> DATA
    DATA --> OFC
```

Panah tegas berarti **memanggil secara langsung** (sinkron). Panah putus-putus berarti **lewat event** (jurnal dibuat otomatis tanpa membuat modul asal bergantung pada Accounting). Penjelasannya ada di [Arsitektur](05-arsitektur-sistem.md).

## 2. Ringkasan modul

| Modul | Kode | Tujuan | Milestone | Spek |
|---|---|---|---|---|
| Core Platform | `core` | Fondasi bersama: user, peran, lokasi, master data, approval, penomoran, audit | M1 | [core.md](../modules/core.md) |
| Inventory / Warehouse | `inventory` | Stok per lokasi, batch & kedaluwarsa, transfer, opname, harga pokok | M2 | [inventory.md](../modules/inventory.md) |
| Purchasing | `purchasing` | Pembelian ke pabrik: PR → PO → penerimaan → tagihan supplier → retur | M3 | [purchasing.md](../modules/purchasing.md) |
| Accounting | `accounting` | Bagan akun, jurnal otomatis, utang/piutang, kas & bank, laporan keuangan | M4 | [accounting.md](../modules/accounting.md) |
| Sales Grosir | `sales` | Order grosir, limit kredit, faktur, pelunasan, retur | M5 | [sales.md](../modules/sales.md) |
| Distribusi | `distribution` | Picking, surat jalan, trip, armada, sopir, bukti terima | M6 | [distribution.md](../modules/distribution.md) |
| POS Kasir | `pos` | Transaksi retail, shift, setoran, retur struk | M7 | [pos.md](../modules/pos.md) |
| Laporan & Dashboard | `reporting` | Laporan operasional dan KPI per peran | M8 | (bagian dari tiap modul + data platform) |
| Data Platform | `data` (Python) | Simulator data dummy, pipeline analitik, forecast | M8 | [10-platform-data-python](10-platform-data-python.md) |
| AI Office 3D | `office-3d` | Visualisasi kantor 3D yang "hidup" mengikuti data | M9 | [11-ai-office-3d](11-ai-office-3d.md) |

**Kenapa Accounting (M4) dikerjakan sebelum Sales (M5)?** Supaya alur pembelian langsung **tertutup sampai jurnal**. Dengan begitu pola posting otomatis sudah teruji sebelum modul-modul berikutnya memakainya.

## 3. Fitur v1 per modul

### Core (`core`)
- Login, logout, ganti password, dan session
- User, peran, permission, serta akses per cabang/gudang
- Organisasi: perusahaan, cabang, gudang, dan lokasi rak
- Master: produk, kategori, merek, satuan & konversi, barcode, supplier, pelanggan, karyawan (data dasar), armada
- Price list dan aturan harga bertingkat
- Mesin approval berbasis aturan (nominal, diskon, limit kredit)
- Penomoran dokumen yang bisa dikonfigurasi per jenis dan cabang
- Audit log otomatis, notifikasi dalam aplikasi, serta import master dari CSV/Excel

### Inventory (`inventory`)
- Stock ledger (buku stok) per produk × lokasi × batch
- Saldo stok real-time, termasuk stok tersedia vs dipesan (reserved)
- Batch & tanggal kedaluwarsa, alokasi FEFO
- Transfer antar gudang (minta → setujui → kirim → dalam perjalanan → terima)
- Stock opname (cycle count & penuh) dan penyesuaian stok
- Harga pokok rata-rata bergerak
- Titik pesan ulang (reorder point) yang menghasilkan saran PR
- Laporan: kartu stok, stok per lokasi, stok mendekati kedaluwarsa, stok mati

### Purchasing (`purchasing`)
- Purchase Request (manual atau dari saran reorder)
- Purchase Order dengan approval bertingkat
- Penerimaan barang (Goods Receipt), termasuk parsial, batch, dan barang rusak
- Tagihan supplier dengan pencocokan 3 arah (PO × GR × invoice)
- Retur pembelian
- Laporan: PO outstanding, kinerja supplier, histori harga beli

### Accounting (`accounting`)
- Bagan akun (COA) standar distributor dan pengaturan akun default
- Aturan posting otomatis per jenis dokumen
- Jurnal umum manual (dengan approval) dan jurnal pembalik
- Utang usaha (AP): tagihan, pembayaran, umur utang
- Piutang usaha (AR): faktur, pelunasan, umur piutang
- Kas & bank: penerimaan, pengeluaran, setoran kasir, rekonsiliasi sederhana
- Periode akuntansi: buka dan tutup
- Laporan: buku besar, neraca saldo, laba rugi, neraca, arus kas sederhana

### Sales Grosir (`sales`)
- Pelanggan dengan limit kredit, termin, dan price list
- Sales Order dengan reservasi stok, cek limit kredit, dan approval
- Faktur penjualan (dari surat jalan yang sudah terkirim)
- Pelunasan (parsial, banyak faktur sekaligus)
- Retur penjualan
- Laporan: penjualan per pelanggan/produk/salesman, SO outstanding

### Distribusi (`distribution`)
- Daftar picking (gabungan beberapa SO, urut lokasi rak)
- Packing dan surat jalan (Delivery Order)
- Trip pengiriman: armada, sopir, urutan drop
- Bukti terima (foto + nama penerima), terima sebagian, atau ditolak
- Laporan: ketepatan kirim, utilisasi armada

### POS Kasir (`pos`)
- Buka shift (modal kas) dan tutup shift (hitung uang, selisih)
- Transaksi: scan barcode, cari produk, ubah qty dan satuan, harga retail, promo
- Pembayaran: tunai, QRIS (dicatat manual), debit, dan campuran
- Cetak struk (printer thermal lewat browser)
- Retur dengan struk, diskon manual sesuai wewenang
- Setoran kas ke pusat dan ringkasan harian yang diposting ke Accounting

## 4. Ditunda (tidak masuk v1)

| Fitur | Alasan ditunda | Kandidat milestone |
|---|---|---|
| HR & Payroll | Domain besar dan terpisah | Ekspansi |
| Manufaktur | Tidak relevan untuk distributor murni | Ekspansi |
| CRM & kunjungan sales | Nilai tinggi tapi tidak kritis | Ekspansi |
| POS offline | Kompleks (sinkronisasi dan konflik) | Setelah v1 stabil |
| e-Faktur / Coretax | Butuh regulasi terbaru dan sertifikat | Saat dipakai perusahaan nyata |
| Aset tetap & penyusutan | Bisa dicatat lewat jurnal manual dulu | Ekspansi |
| Budgeting | | Ekspansi |
| Multi-company & konsolidasi | Struktur sudah disiapkan (`company_id`) tapi UI belum | Ekspansi |

## 5. Matriks peran × modul (ringkas)

`●` = pengguna utama, `○` = akses terbatas/lihat. Detail permission ada di [08-keamanan-dan-akses](08-keamanan-dan-akses.md).

| Peran | Core | Inventory | Purchasing | Accounting | Sales | Distribusi | POS |
|---|---|---|---|---|---|---|---|
| Direktur | ○ | ○ | ● approve | ○ | ● approve | ○ | ○ |
| Purchasing | ○ | ○ | ● | | | | |
| Kepala Gudang | | ● | ○ | | ○ | ○ | |
| Staff Gudang | | ● | ○ terima | | | ○ picking | |
| Admin Sales | | ○ | | | ● | ○ | |
| Salesman | | ○ | | | ● order sendiri | | |
| Kepala Toko | | ● toko | | | | | ● |
| Kasir | | | | | | | ● |
| Dispatcher | | ○ | | | ○ | ● | |
| Sopir | | | | | | ● trip sendiri | |
| AR/AP | | | ○ | ● | ○ | | ○ setoran |
| Akuntan | | ○ | ○ | ● | ○ | | ○ |
| Admin IT | ● | | | | | | |
