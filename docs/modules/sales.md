# Spek Modul: Sales Grosir

**Kode:** `sales` · **Status:** Stable (v0.6.0) · **Milestone:** M5 · **Terakhir diupdate:** 2026-11-11

> Penjualan ke pelanggan grosir (warung, minimarket, agen): order, kontrol kredit, faktur, pelunasan, dan retur. Alurnya ada di [Alur Bisnis §2](../foundation/04-alur-bisnis.md#2-order-to-cash-grosir-jual-sampai-terima-uang).

---

## 1. Scope
| Masuk v1 | Tidak masuk v1 |
|---|---|
| SO oleh admin sales & salesman (web responsif) | Order offline salesman |
| Harga otomatis dari price list + diskon baris | Skema rabat akhir tahun |
| Cek stok & reservasi FEFO | Backorder otomatis |
| Limit kredit & approval | Credit scoring otomatis (M8 memberi saran) |
| Faktur dari DO terkirim | Faktur pajak elektronik |
| Pelunasan parsial, multi-faktur, giro | Pencairan giro & tolakan (dicatat di parking lot) |
| Retur penjualan | |

## 4. Aturan bisnis
| ID | Aturan |
|---|---|
| SAL-R01 | Harga = price list pelanggan untuk satuan tersebut. Jika qty memenuhi minimum price list lebih rendah, harga terbaik dipakai |
| SAL-R02 | Eksposur kredit = piutang terbuka + SO terkonfirmasi belum difaktur + SO ini. Jika > limit → approval |
| SAL-R03 | Pelanggan dengan faktur lewat jatuh tempo > 30 hari → SO baru butuh approval |
| SAL-R04 | Diskon baris > batas role → approval Manajer Penjualan |
| SAL-R05 | Faktur dibuat dari qty yang diterima di DO. Jatuh tempo = tanggal faktur + termin |
| SAL-R06 | Pelunasan dialokasikan ke faktur tertua lebih dulu (default, bisa diubah manual) |
| SAL-R07 | Retur wajib referensi faktur/DO. Barang rusak masuk lokasi karantina |
| SAL-R08 | Surat jalan tidak melebihi sisa SO; berangkat dari stok yang dipesan (ADR-019) |
| SAL-R09 | Salesman hanya melihat & mengelola pelanggannya sendiri |
| SAL-R10 | Setoran salesman: kekurangan wajib alasan, dicatat sebagai selisih kas (ADR-020) |

## 11. Pertanyaan terbuka
| # | Pertanyaan | Pengaruh ke |
|---|---|---|
| 1 | ~~Salesman menagih?~~ Terjawab M5: ya, lewat Kas Salesman & setoran (ADR-020) | – |
| 2 | Apakah pelanggan bisa ambil sendiri di gudang/toko (tanpa pengiriman)? | Alur DO |
| 3 | Bagaimana komisi salesman dihitung? | Laporan / parking lot |
