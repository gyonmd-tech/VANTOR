# 10 — Platform Data (Python)

**Status:** Review · **Versi:** 1.0 · **Tanggal:** 2026-11-08 · **Pemilik:** Architect + DBA

> Bagian Python dari Sinergi ERP punya tiga tugas: **(1) menghidupkan sistem** dengan data dummy yang realistis dan banyak, **(2) mengalirkan data** dari transaksi ke data mart analitik, dan **(3) memberi kecerdasan** seperti forecast permintaan dan deteksi anomali yang hasilnya kembali ke sistem.

---

## 1. Komponen

```
services/data/
├── pyproject.toml            # dikelola uv
├── simulator/                # (1) mesin simulasi bisnis
│   ├── config/smd.yaml       #     parameter dari Studi Kasus §6
│   ├── actors/               #     purchasing.py, salesman.py, cashier.py, driver.py, finance.py
│   ├── calendar.py           #     hari kerja, akhir pekan, Ramadan/Lebaran, gajian
│   ├── api_client.py         #     klien REST + Idempotency-Key
│   └── run.py                #     uv run sim --from 2025-11-01 --to 2026-10-31
├── dbt/                      # (2) transformasi SQL → schema analytics
│   ├── models/staging/       #     stg_sales_orders, stg_pos_sales, ...
│   └── models/marts/         #     mart_sales_daily, mart_stock_position, mart_ar_aging, ...
├── analytics/                # (3) forecast, anomali, ABC/XYZ (Polars, statsmodels)
└── notebooks/                # eksplorasi (Jupyter)
```

## 2. Simulator: kenapa lewat API?

| Pilihan | Hasil |
|---|---|
| Insert langsung ke DB | Cepat, tapi data bisa **melanggar aturan bisnis** (stok minus, jurnal tidak seimbang) dan tidak menguji apa pun |
| **Lewat API** ✅ | Lebih lambat, tapi setiap transaksi melewati aturan yang sama dengan user asli, sehingga data **pasti konsisten** dan simulator sekaligus menjadi **uji integrasi & beban** |

Untuk mempercepat: simulator berjalan **hari demi hari** dengan paralelisme per aktor (asyncio + httpx), dan API menyediakan mode `SIMULATION_CLOCK` yang memungkinkan tanggal dokumen di masa lalu (hanya untuk user simulator di lingkungan non-produksi).

### Siklus satu hari simulasi

```mermaid
flowchart TD
    A[Mulai hari D] --> B[Purchasing: cek saran reorder → buat & approve PO]
    B --> C[Gudang: terima PO yang jatuh tempo kedatangan<br/>dengan variasi qty/rusak]
    C --> D[Toko: minta transfer jika stok display rendah]
    D --> E[Sales: generate SO sesuai pola pelanggan]
    E --> F[Dispatcher: pick list + trip + DO]
    F --> G[Sopir: terkirim / sebagian / ditolak]
    G --> H[Kasir: buka shift → ratusan transaksi<br/>pola jam sibuk → tutup shift]
    H --> I[Finance: bayar supplier jatuh tempo, terima pelunasan<br/>sebagian pelanggan telat]
    I --> J{Akhir minggu/bulan?}
    J -- ya --> K[Cycle count / tutup periode]
    J -- tidak --> L[Hari berikutnya]
    K --> L
```

### Realisme yang disimulasikan

| Pola | Cara |
|---|---|
| Musiman | Ramadan & menjelang Lebaran: penjualan ×1,8. Akhir tahun ×1,2 |
| Mingguan & harian | Akhir pekan ramai di toko. Jam sibuk kasir 10–12 dan 17–19 |
| Popularitas produk | Distribusi Pareto: 20% SKU = 80% omzet (sehingga analisis ABC jadi bermakna) |
| Perilaku pelanggan | Tiap pelanggan punya frekuensi order, keranjang favorit, dan kedisiplinan bayar |
| Kenaikan harga | Pabrik menaikkan harga 2–3x setahun, menguji moving average dan margin |
| Kejadian buruk | Barang rusak saat diterima, salah kirim, pelanggan menolak, selisih kas, stok hilang |
| Pertumbuhan | Omzet tumbuh ± 1% per bulan, dan ada pelanggan baru serta pelanggan yang berhenti |

### Target volume dataset demo (12 bulan)

| Data | Perkiraan |
|---|---|
| Produk / pelanggan / supplier | 800 / 300 / 12 |
| Purchase order | ± 300 |
| Sales order grosir | ± 12.000 |
| Transaksi kasir | ± 270.000 (3 toko) |
| Stock movement | ± 1,5 juta baris |
| Journal line | ± 300.000 |

Mode `--profile small` (1 bulan, 1 toko) disediakan untuk pengembangan cepat.

## 3. Pipeline analitik (dbt)

| Lapisan | Contoh model | Isi |
|---|---|---|
| `staging` | `stg_pos_sale_lines`, `stg_delivery_orders` | Pembersihan dan penamaan seragam, 1:1 dengan tabel sumber |
| `intermediate` | `int_sales_unified` | Grosir + retail disatukan dalam satu bentuk |
| `marts` | `mart_sales_daily`, `mart_product_abc`, `mart_stock_position`, `mart_stock_aging`, `mart_ar_aging`, `mart_delivery_performance`, `mart_cashier_variance`, `mart_margin_by_product` | Siap dipakai dashboard & 3D Office |

Dijadwalkan setiap jam (dev: manual `uv run dbt build`). Kesegaran data dashboard: maks. 1 jam. Angka operasional real-time (stok, antrean) tetap dibaca dari API.

## 4. Kecerdasan (analytics)

| Fitur | Metode awal | Hasil masuk ke sistem lewat |
|---|---|---|
| Forecast permintaan per SKU × lokasi | Moving average musiman → ETS/Prophet jika perlu | `POST /purchasing/reorder-suggestions` |
| Klasifikasi ABC/XYZ | Pareto nilai & variasi permintaan | Atribut produk (untuk prioritas opname) |
| Deteksi anomali kasir | Z-score selisih kas & retur per kasir | Notifikasi ke Kepala Toko |
| Risiko piutang | Skor dari histori keterlambatan | Saran limit kredit |

## 5. Keamanan data

- Koneksi DB memakai role `analytics_ro` (SELECT saja ke schema modul, ALL ke schema `analytics`).
- Simulator memakai akun API khusus dengan permission penuh **hanya di lingkungan dev/demo**. Mode simulasi dimatikan paksa saat `NODE_ENV=production`.
