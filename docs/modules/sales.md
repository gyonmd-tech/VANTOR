# Spek Modul: Sales Grosir

**Kode:** `sales` · **Status:** Draft · **Milestone:** M5 · **Terakhir diupdate:** 2026-11-08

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

## 11. Pertanyaan terbuka
| # | Pertanyaan | Pengaruh ke |
|---|---|---|
| 1 | Apakah salesman juga menagih dan menerima uang tunai? | Kas, setoran salesman |
| 2 | Apakah pelanggan bisa ambil sendiri di gudang/toko (tanpa pengiriman)? | Alur DO |
| 3 | Bagaimana komisi salesman dihitung? | Laporan / parking lot |
