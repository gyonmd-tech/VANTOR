# Spec: M5 — Sales Grosir + AR

**Tanggal:** 2026-11-11 · **Status:** Disetujui pemilik ("Setuju, kerjakan") · **Feature slug:** `m5-sales`
**Keputusan brainstorm:** Q1 **A** DO sederhana di M5 (berangkat = stok keluar, diterima = qty terima/tolak → faktur otomatis); Q2 **B** kontrol kredit lewat approval Manajer Penjualan; Q3 **C** pelunasan di kantor + giro + salesman menagih di lapangan & setoran; Q4 **B** retur dari faktur → approval → gudang memeriksa; Q5 **C** daftar harga + diskon berbatas peran + promo grosir.
**Dasar:** docs/modules/sales.md, foundation/04 §2, ADR-012 (harga), ADR-013/014 (stok), ADR-017/018 (posting & periode), ADR-019/020/021.

## Scope
| # | Fitur | Isi |
|---|---|---|
| C1 | Modul & data | Modul `sales` (schema `sales`): sales_orders(+lines, +reservations), deliveries(+lines), sales_invoices(+lines), customer_receipts(+allocations), salesman_deposits(+receipts), sales_returns(+lines), ar_items. Mesin promo di `core/pricing` (tabel `core.promotions`). Kolom baru `customer_profiles.salesman_id` |
| C2 | Sales order | Pelanggan (aktif, punya daftar harga), gudang (jenis WAREHOUSE), salesman, tanggal kirim. Baris: produk, satuan, qty, harga daftar (otomatis, harga terbaik per qty minimum), diskon %, harga akhir, promo. Baris bonus promo berharga 0. PPN dari pengaturan pajak |
| C3 | Kontrol kredit & diskon | Saat diajukan: eksposur = piutang terbuka + SO terkonfirmasi belum difaktur + SO ini; > limit, tunggakan > 30 hari, atau diskon > batas peran (Salesman 2%, Admin Sales 5%; pengaturan `sales.max_discount_*`) → approval SO Manajer Penjualan (satu kartu, semua alasan). Pelanggan termin 0: hanya cek tunggakan |
| C4 | Reservasi stok | SO terkonfirmasi → reservasi FEFO per batch & rak (ADR-019). Stok tersedia = fisik − dipesan. Tutup SO / batal → lepas reservasi |
| C5 | Surat jalan (DO) | Dari SO terkonfirmasi (sebagian boleh). Cetak. Berangkat → stok keluar dari batch yang dipesan (event `inventory.StockPosted` movement DO). Konfirmasi terima per baris: diterima / ditolak (ditolak → masuk lagi ke rak staging, movement RTW). → faktur otomatis |
| C6 | Faktur (SI) | Dari qty diterima DO; harga & diskon dari SO; PPN; jatuh tempo = tanggal + termin pelanggan; cetak. AR item. Event `sales.SalesInvoicePosted` |
| C7 | Pelunasan (RCV) | Staf Keuangan: tunai/transfer ke rekening kas/bank, atau giro (no, bank, jatuh tempo) ke akun Giro Diterima. Banyak faktur, sebagian, alokasi otomatis faktur tertua dulu (bisa diubah), saldo kredit (nota kredit) ikut dialokasikan. Daftar giro jatuh tempo; cair = bukti kas TRANSFER dari rekening "Giro Diterima" (M4) |
| C8 | Tagihan & setoran salesman | Salesman (HP) mencatat tagihan tunai/giro dari pelanggannya → Kas Salesman (rekening kas per salesman, dibuat otomatis). Setoran (DEP): Staf Keuangan menerima uang ke rekening kantor untuk tagihan-tagihan salesman; kurang → Beban Selisih Kas (alasan wajib) |
| C9 | Retur (SRT) | Dari baris faktur (qty ≤ difaktur − diretur), alasan → approval SRT Manajer Penjualan → gudang terima & periksa (baik → rak staging/penyimpanan, rusak → karantina) → posting: stok masuk dengan HPP saat jual, nota kredit (AR item negatif) |
| C10 | Promo (ADR-021) | Manajer Penjualan: promo BONUS (beli N satuan X gratis M satuan Y) atau DISCOUNT (% untuk produk/kategori), periode, daftar harga, qty minimum, aktif/nonaktif. Diterapkan otomatis saat SO disimpan; satu promo terbaik per baris |
| C11 | Piutang & laporan | Daftar piutang & jatuh tempo, umur piutang, giro jatuh tempo, penjualan per pelanggan/salesman/produk; dashboard Penjualan |
| C12 | Data dummy | `uv run seed-sales`: ± 4 minggu SO→DO→faktur→pelunasan (transfer/giro/salesman)→setoran, beberapa retur |

## Aturan bisnis
| ID | Aturan |
|---|---|
| SAL-R01 | Harga = daftar harga pelanggan untuk satuan & cabang gudang pada tanggal SO; harga terbaik bila qty memenuhi minimum |
| SAL-R02 | Eksposur > limit → approval (pelanggan termin 0 tidak dicek limit) |
| SAL-R03 | Ada faktur lewat jatuh tempo > 30 hari → approval |
| SAL-R04 | Diskon baris > batas peran → approval Manajer Penjualan |
| SAL-R05 | Faktur dari qty diterima DO; jatuh tempo = tanggal faktur + termin |
| SAL-R06 | Alokasi pelunasan default ke faktur tertua; total alokasi ≤ uang diterima + saldo kredit dipakai |
| SAL-R07 | Retur wajib dari faktur; rusak ke karantina |
| SAL-R08 | DO tidak melebihi sisa SO; berangkat hanya bila stok dipesan cukup |
| SAL-R09 | Salesman hanya melihat & mengelola pelanggannya sendiri |
| SAL-R10 | Setoran: uang disetor ≤ total tagihan salesman yang belum disetor; kekurangan wajib alasan |

## Izin & peran
| Izin | Peran |
|---|---|
| `sales.order.view` | Admin Sales, Salesman, Manajer Penjualan, Kepala Gudang, Staf Keuangan, Manajer Keuangan, Akuntan, Direktur |
| `sales.order.manage` | Admin Sales, Salesman (pelanggan sendiri), Manajer Penjualan |
| `sales.delivery.manage` | Kepala Gudang, Admin Sales |
| `sales.receipt.manage` | Staf Keuangan, Manajer Keuangan |
| `sales.collection.create` (tagihan lapangan) | Salesman |
| `sales.return.manage` | Admin Sales, Salesman, Kepala Gudang (terima) |
| `core.promo.manage` | Manajer Penjualan |
| `sales.ar.view` | Admin Sales, Manajer Penjualan, Staf Keuangan, Manajer Keuangan, Akuntan, Direktur |
Peran baru SALES_ADMIN, SALESMAN; user demo `admin.sales`, `salesman.1`, `salesman.2`, `manajer.sales`. Aturan approval: SO L1 Manajer Penjualan (dipanggil hanya bila ada alasan), SRT L1 Manajer Penjualan. Nomor: SO, DO, SI, RCV (ada), SRT, DEP.

## Kriteria terima
- SO GROSIR-2 12 DUS memakai harga minimum 10 DUS; promo beli 10 gratis 1 menambah baris bonus.
- SO di atas limit + diskon 7% oleh Admin Sales → satu approval dengan 2 alasan; disetujui → terkonfirmasi & stok dipesan (stok tersedia turun, fisik tetap).
- DO 10 dari 12 DUS berangkat → stok & HPP; diterima 9, ditolak 1 → 1 DUS kembali ke staging, faktur 9 DUS + PPN, jatuh tempo +30.
- Pelunasan giro → Giro Diterima, faktur lunas; cair → bank. Tagihan salesman Rp 1 jt → setoran Rp 990 rb dengan alasan → selisih Rp 10 rb ke beban.
- Retur 1 DUS setelah lunas → saldo kredit pelanggan dipakai di pelunasan berikutnya.
- Checklist tutup buku: Piutang = sub-ledger; Persediaan = buku stok (dengan DO & retur).
