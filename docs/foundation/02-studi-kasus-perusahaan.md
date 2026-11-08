# 02 — Studi Kasus: PT Sumber Makmur Distribusi

**Status:** Review · **Versi:** 1.0 · **Tanggal:** 2026-11-08 · **Pemilik:** Product Manager

> Perusahaan fiktif yang dipakai sebagai acuan kebutuhan, aturan bisnis, data dummy, dan demo. Semua angka di bawah ini menjadi **parameter simulator data** (lihat [10-platform-data-python](10-platform-data-python.md)).
> Kalau kamu menemukan kasus nyata yang berbeda, catat di `docs/cases/` lalu sesuaikan dokumen ini lewat revisi.

---

## 1. Profil

| Item | Nilai |
|---|---|
| Nama | PT Sumber Makmur Distribusi (singkatan dokumen: **SMD**) |
| Bidang | Distributor barang konsumsi (sembako, makanan & minuman kemasan, kebutuhan rumah tangga) |
| Pemasok | 12 pabrik/principal (contoh: pabrik mi instan, minyak goreng, sabun, air minum kemasan) |
| Jumlah SKU | ± 800 SKU aktif |
| Saluran jual | **Retail** (3 toko, pembeli datang langsung ke kasir) dan **Grosir** (± 300 pelanggan: warung, minimarket, agen) |
| Karyawan | ± 60 orang |
| Omzet (asumsi) | ± Rp 4–6 miliar per bulan (70% grosir, 30% retail) |
| Wilayah | Bekasi dan sekitarnya |

## 2. Lokasi

| Kode | Nama | Jenis | Fungsi |
|---|---|---|---|
| `HO` | Kantor Pusat Bekasi | Kantor | Manajemen, finance, purchasing, admin sales |
| `DC-CKR` | Gudang Pusat Cikarang | Gudang utama | Terima barang pabrik, simpan, kirim ke toko dan pelanggan grosir |
| `TK-BKS` | Toko Bekasi Kota | Toko + gudang kecil | Retail dan pengambilan grosir kecil |
| `TK-CBT` | Toko Cibitung | Toko + gudang kecil | Retail |
| `TK-TMB` | Toko Tambun | Toko + gudang kecil | Retail |

Setiap gudang dibagi menjadi **lokasi rak** (contoh: `DC-CKR/A-01-03` = zona A, rak 01, tingkat 03). Toko punya dua lokasi: `RAK-DISPLAY` dan `GUDANG-BELAKANG`.

## 3. Struktur organisasi

```mermaid
flowchart TD
    DIR[Direktur Utama] --> FIN[Manajer Keuangan]
    DIR --> OPS[Manajer Operasional]
    DIR --> SAL[Manajer Penjualan]
    FIN --> ACC[Akuntan]
    FIN --> ARAP[Staff AR/AP]
    FIN --> KASIRPUSAT[Kasir Pusat / Treasury]
    OPS --> PUR[Purchasing]
    OPS --> KGD[Kepala Gudang DC]
    OPS --> LOG[Dispatcher Logistik]
    KGD --> GDG[Staff Gudang / Picker]
    LOG --> SPR[Sopir + Kenek]
    SAL --> ADS[Admin Sales Grosir]
    SAL --> SLM[Salesman Lapangan]
    SAL --> KTK[Kepala Toko x3]
    KTK --> KSR[Kasir Toko]
    DIR --> IT[Admin IT]
```

## 4. Produk & satuan

| Atribut | Contoh / Aturan |
|---|---|
| Kategori | Sembako, Mi & Makanan Instan, Minuman, Perawatan Diri, Kebersihan Rumah, Snack |
| Satuan bertingkat (UoM) | `DUS` = 12 `PAK` = 48 `PCS` (konversi per produk) |
| Satuan beli | Biasanya DUS/karton dari pabrik |
| Satuan jual | Grosir: DUS/PAK. Retail: PCS/PAK |
| Barcode | Barcode per satuan (barcode PCS berbeda dengan barcode DUS) |
| Kedaluwarsa | Produk makanan/minuman dilacak per **batch + tanggal kedaluwarsa**, dan barang keluar memakai aturan **FEFO** (yang paling dekat kedaluwarsa keluar dulu) |
| Harga pokok | **Rata-rata bergerak (moving average)** per produk per perusahaan |

### Tingkat harga

| Price list | Untuk | Contoh aturan |
|---|---|---|
| `RETAIL` | Pembeli toko | Harga per PCS/PAK |
| `GROSIR-1` | Warung/toko kecil | Minimal 1 DUS, ± 8% di bawah retail |
| `GROSIR-2` | Agen/minimarket | Minimal 10 DUS per order atau pelanggan berstatus agen, ± 12% di bawah retail |
| Promo | Periode tertentu | Diskon %, potongan nominal, beli X gratis Y |

## 5. Peran & persona

| Peran | Pekerjaan utama di sistem | Lokasi | Perangkat |
|---|---|---|---|
| **Direktur** | Melihat dashboard, menyetujui transaksi besar | HO | Laptop/HP |
| **Purchasing** | Membuat PR/PO ke pabrik, memantau kedatangan barang | HO | Laptop |
| **Kepala Gudang** | Menyetujui transfer dan opname, memantau stok | DC | Laptop |
| **Staff Gudang** | Menerima barang, menaruh di rak, picking, opname | DC/Toko | HP/tablet + scanner |
| **Admin Sales Grosir** | Menginput sales order, cek limit kredit | HO | Laptop |
| **Salesman** | Mengambil order di lapangan, menagih | Lapangan | HP (web responsif) |
| **Kepala Toko** | Buka/tutup toko, minta stok ke DC, cek setoran | Toko | Laptop |
| **Kasir** | Transaksi retail, retur kecil, tutup shift | Toko | PC kasir + scanner + printer struk |
| **Dispatcher** | Mengatur trip pengiriman, armada, dan sopir | DC | Laptop |
| **Sopir** | Melihat daftar antar, konfirmasi terima (foto/TTD) | Jalan | HP |
| **Staff AR/AP** | Tagihan supplier, pembayaran, penagihan pelanggan | HO | Laptop |
| **Akuntan** | Memeriksa jurnal, tutup periode, membuat laporan | HO | Laptop |
| **Admin IT** | Mengelola user, peran, dan konfigurasi | HO | Laptop |

## 6. Angka operasional (parameter simulasi)

| Parameter | Nilai rata-rata | Variasi |
|---|---|---|
| PO ke pabrik | 25 per bulan | Lebih banyak menjelang Lebaran |
| Baris per PO | 15 SKU | 5–40 |
| Sales order grosir | 40 per hari | Senin dan awal bulan tertinggi |
| Baris per SO | 8 SKU | 1–30 |
| Transaksi kasir per toko | 250 per hari | Akhir pekan ×1,4; Ramadan ×1,8 |
| Item per struk | 4 | 1–25 |
| Trip pengiriman | 10 per hari | 4–8 drop per trip |
| Transfer DC → toko | 3 per minggu per toko | |
| Pelanggan bayar tempo | 60% dari pelanggan grosir | Tempo 14 atau 30 hari, 10% terlambat |
| Stock opname | Cycle count mingguan, opname penuh tiap kuartal | Selisih wajar 0,2–0,5% |
| Retur penjualan | 1,5% dari nilai grosir | Rusak, kedaluwarsa, salah kirim |

## 7. Kebijakan bisnis

| Kebijakan | Aturan |
|---|---|
| Approval PO | < Rp 50 jt cukup Manajer Operasional. ≥ Rp 50 jt perlu Direktur |
| Limit kredit | Per pelanggan. SO yang melebihi limit atau punya piutang lewat jatuh tempo perlu approval Manajer Penjualan |
| Diskon manual | Kasir maks. 5%. Kepala toko maks. 10%. Di atas itu perlu Manajer Penjualan |
| Retur | Maks. 7 hari untuk retail (wajib struk). Grosir sesuai kesepakatan dan wajib dicek gudang |
| Selisih kas kasir | Dicatat per shift. Selisih > Rp 50.000 wajib berita acara |
| Pajak | PPN dengan tarif yang bisa dikonfigurasi. Perusahaan berstatus PKP. Faktur pajak di luar scope v1 (hanya disiapkan datanya) |
| Periode akuntansi | Bulanan. Periode yang sudah ditutup tidak bisa menerima transaksi baru |
| Mata uang | IDR saja |

## 8. Jam operasional

- Kantor dan DC: Senin–Sabtu, 08.00–17.00
- Toko: setiap hari, 07.00–21.00, dalam 2 shift kasir (07–14 dan 14–21)
- Pengiriman: Senin–Sabtu, berangkat 08.00 dan 13.00
