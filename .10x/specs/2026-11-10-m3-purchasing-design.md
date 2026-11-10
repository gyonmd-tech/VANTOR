# Spec: M3 — Purchasing

**Tanggal:** 2026-11-10 · **Status:** Menunggu persetujuan pemilik · **Feature slug:** `m3-purchasing`
**Keputusan brainstorm:** Q1 diskon bertingkat per baris + bonus barang (bonus = stok berharga 0); Q2 PR opsional (saran → PR → PO per supplier, atau PO langsung); Q3 GR ≤ sisa PO + toleransi lebih-kirim per supplier, barang rusak ditolak di tempat atau ke karantina → retur / penyesuaian; Q4 3-way match per baris, satu tagihan banyak GR/PO, faktur pajak & PPN masukan terpisah, jatuh tempo dari termin supplier.
**Dasar:** docs/modules/purchasing.md, foundation/04 §1 (procure-to-pay), ADR-001/004/005/010, `InventoryFacade` (M2), ADR-015, ADR-016.

## Scope
| # | Fitur | Isi |
|---|---|---|
| C1 | Modul & data | Modul baru `purchasing`, schema PostgreSQL `purchasing`. Supplier = mitra `isSupplier` (M1b) + kolom baru **toleransi lebih-kirim %** (default 0) |
| C2 | Permintaan pembelian (PR) | Kepala Gudang membuat PR untuk gudangnya: manual atau **dari daftar "perlu dipesan"** (M2, qty = saran). DRAFT → DIAJUKAN → SEBAGIAN DIPROSES / DIPROSES · DIBATALKAN. Tanpa approval |
| C3 | Purchase Order (PO) | Supplier, gudang tujuan, tanggal kirim. Baris: produk, satuan, qty, **bonus qty**, harga per satuan, **diskon bertingkat** (maks. 3, % berurutan), asal baris (PR / langsung). Harga awal = harga beli terakhir dari supplier itu. PPN dari pengaturan pajak. "Gabung PR": baris PR terbuka dikelompokkan per supplier pilihan → PO |
| C4 | Approval PO | Lewat mesin approval (docType PO, nilai = subtotal setelah diskon, sebelum PPN): Manajer Operasional; ≥ Rp 50 jt + Direktur (aturan seed). DRAFT → MENUNGGU APPROVAL → DISETUJUI / DITOLAK (kembali DRAFT) |
| C5 | Cetak PO | Halaman cetak (PDF dari browser): kop perusahaan, supplier, baris, diskon, bonus, PPN, total, tanda tangan |
| C6 | Penerimaan barang (GR) | Dari satu PO yang disetujui, ramah HP (scan): per baris qty diterima, bonus diterima, **ditolak di tempat**, **ke karantina**, batch + ED (produk lacak batch). Maks. sisa PO × (1 + toleransi supplier). Posting langsung lewat `InventoryFacade.receive` (harga pokok = harga bersih per satuan dasar; bonus = 0). PO → SEBAGIAN DITERIMA / DITERIMA |
| C7 | Tutup PO | PO bisa ditutup manual walau belum diterima penuh (alasan wajib); sisa dibatalkan |
| C8 | Retur pembelian (PRT) | Dari baris GR (biasanya stok karantina): pilih rak & batch, qty ≤ diterima − sudah diretur. Lewat mesin approval docType PRT (tanpa aturan = langsung). Mengurangi stok (`InventoryFacade` keluar dari rak/batch tertentu) dan qty yang boleh ditagih |
| C9 | Tagihan supplier (PI) | Nomor tagihan supplier (unik per supplier), tanggal, **jatuh tempo = tanggal + termin supplier**, no. faktur pajak. Baris dari GR (boleh banyak GR/PO supplier yang sama): qty & harga. **3-way match** per baris (ADR-016) → SIAP BAYAR atau MENUNGGU APPROVAL (docType PI, Manajer Keuangan) → SIAP BAYAR / DITOLAK. Pembayaran di M4 |
| C10 | Laporan & dashboard | PO outstanding (sisa per baris), tagihan jatuh tempo, riwayat harga beli per produk. Dashboard: widget Purchasing (PO menunggu approval, GR hari ini, tagihan jatuh tempo 7 hari) |
| C11 | Event | `purchasing.GoodsReceived`, `purchasing.PurchaseReturned`, `purchasing.SupplierInvoiceReady` bernilai (dasar jurnal M4) |
| C12 | Data dummy | Python: riwayat PR/PO/GR/tagihan beberapa minggu lewat API (supplier & produk M1b) |

## Aturan bisnis
| ID | Aturan |
|---|---|
| PUR-R01 | PO hanya ke supplier aktif; harga awal = harga beli terakhir supplier tsb untuk produk & satuan itu |
| PUR-R02 | Approval PO sesuai aturan approval (seed: Manajer Operasional; ≥ Rp 50 jt + Direktur) |
| PUR-R03 | Qty diterima per baris ≤ sisa × (1 + toleransi supplier %); bonus diterima ≤ bonus PO × (1 + toleransi) |
| PUR-R04 | Ditolak di tempat tidak masuk stok; ke karantina masuk rak KARANTINA gudang tujuan (berharga, bisa diretur) |
| PUR-R05 | 3-way match per baris tagihan: harga > 1% dari harga bersih PO, atau qty > (diterima − diretur − sudah ditagih) → approval |
| PUR-R06 | PO ditutup manual wajib alasan; tidak bisa ditutup bila ada GR menunggu (tidak ada di M3) |
| PUR-R07 | GR tidak bisa dibatalkan; koreksi lewat retur pembelian atau penyesuaian stok |
| PUR-R08 | Diskon bertingkat dihitung berurutan: harga × (1 − d1) × (1 − d2) × (1 − d3), dibulatkan per baris 2 desimal (ADR-015) |
| PUR-R09 | PKP: PPN masukan tidak masuk harga pokok; non-PKP: harga pokok termasuk PPN (ADR-015) |
| PUR-R10 | Nomor tagihan supplier unik per supplier; satu tagihan hanya untuk satu supplier |

## Izin & peran
| Izin | Peran (seed) |
|---|---|
| `purchasing.request.create` | Kepala Gudang, Manajer Operasional |
| `purchasing.order.view` | Purchasing, Kepala Gudang, Manajer Operasional, Direktur, Manajer Keuangan |
| `purchasing.order.manage` | Purchasing |
| `purchasing.receipt.create` | Kepala Gudang |
| `purchasing.return.manage` | Kepala Gudang, Purchasing |
| `purchasing.invoice.manage` | Manajer Keuangan, Purchasing |

## Kriteria terima
- Dari daftar "perlu dipesan" GD-CKR → PR → gabung jadi 1 PO per supplier, harga awal dari harga beli terakhir.
- PO dengan diskon 10% + 2% dan bonus 1 dus per 10 dus: total & harga pokok benar; PO ≥ Rp 50 jt butuh 2 level approval.
- GR sebagian di HP (scan) dengan batch/ED: stok & harga pokok rata-rata naik/turun sesuai; bonus berharga 0; 2 dus rusak ke karantina; lebih-kirim di atas toleransi ditolak.
- Retur 2 dus karantina → stok karantina 0, qty yang bisa ditagih berkurang.
- Tagihan menggabungkan 2 GR: cocok → siap bayar; harga beda 3% → menunggu approval Manajer Keuangan; jatuh tempo = tanggal + termin.
- Invarian stok M2 (I2, I3) tetap lulus; event bernilai terbit untuk GR, retur, tagihan.
