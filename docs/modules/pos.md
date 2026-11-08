# Spek Modul: POS Kasir

**Kode:** `pos` · **Status:** Draft · **Milestone:** M7 · **Terakhir diupdate:** 2026-11-08
**ADR terkait:** ADR-006

> Kasir toko retail: transaksi cepat berbasis scan, pengelolaan shift dan uang kas, promo, retur, dan setoran. Alurnya ada di [Alur Bisnis §3](../foundation/04-alur-bisnis.md#3-penjualan-retail-kasir).

---

## 1. Scope
| Masuk v1 | Tidak masuk v1 |
|---|---|
| Terminal per toko, buka/tutup shift, hitung pecahan uang | Mode offline |
| Scan barcode (scanner USB = keyboard), cari nama/kode | Timbangan digital |
| Harga RETAIL, promo otomatis (diskon %, potongan, beli X gratis Y) | Member/poin |
| Diskon manual sesuai wewenang + PIN atasan | |
| Bayar tunai, QRIS (dicatat manual), debit, campuran | Integrasi EDC/QRIS dinamis |
| Struk thermal 58/80 mm via print browser | Driver printer khusus |
| Retur dengan struk (≤ 7 hari) | Retur tanpa struk |
| Setoran kas, ringkasan harian diposting ke Accounting | |

## 4. Aturan bisnis
| ID | Aturan |
|---|---|
| POS-R01 | Satu kasir hanya punya satu shift terbuka per terminal |
| POS-R02 | Transaksi hanya bisa dibuat saat shift `OPEN` |
| POS-R03 | Diskon manual: kasir ≤ 5%, kepala toko ≤ 10%, di atas itu ditolak di POS |
| POS-R04 | Setiap transaksi memakai `Idempotency-Key` dari klien sehingga tidak ada transaksi ganda saat retry |
| POS-R05 | Tutup shift: uang fisik dihitung per pecahan. Selisih > Rp 50.000 wajib catatan & verifikasi kepala toko |
| POS-R06 | Jurnal diringkas per shift. Detail struk tetap bisa ditelusuri |
| POS-R07 | Membatalkan transaksi setelah selesai = retur (bukan hapus) dan butuh PIN kepala toko |

## Target performa
- Scan → baris muncul < 150 ms. Bayar → struk tercetak < 2 detik.
- Bisa dioperasikan penuh dengan keyboard: `F2` cari, `F4` qty, `F8` diskon, `F10` bayar, `Esc` batal baris.

## 11. Pertanyaan terbuka
| # | Pertanyaan | Pengaruh ke |
|---|---|---|
| 1 | Seberapa sering internet toko putus? (menentukan urgensi offline) | ADR-006 |
| 2 | Apakah ada penjualan grosir kecil langsung di kasir toko (harga grosir di POS)? | Price list di POS |
| 3 | Apakah struk perlu mencantumkan PPN terpisah? | Format struk |
