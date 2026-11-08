# 04 — Alur Bisnis & Status Dokumen

**Status:** Review · **Versi:** 1.0 · **Tanggal:** 2026-11-08 · **Pemilik:** Product Manager + Architect

> Alur kerja end-to-end PT Sumber Makmur Distribusi beserta **status setiap dokumen** dan **dampaknya** ke stok dan akuntansi. Inilah "tulang punggung" yang membuat sistem kokoh: setiap langkah menghasilkan dokumen, dan setiap dokumen punya status serta dampak yang pasti.

---

## 0. Aturan umum semua dokumen

```mermaid
stateDiagram-v2
    [*] --> DRAFT: dibuat
    DRAFT --> PENDING_APPROVAL: diajukan (jika butuh approval)
    PENDING_APPROVAL --> DRAFT: ditolak / dikembalikan
    PENDING_APPROVAL --> APPROVED: disetujui
    DRAFT --> APPROVED: diajukan (tanpa approval)
    APPROVED --> POSTED: diposting (dampak stok/uang terjadi)
    POSTED --> CANCELLED: dibatalkan (via dokumen pembalik)
    DRAFT --> VOID: dibuang
    POSTED --> [*]
```

| Aturan | Penjelasan |
|---|---|
| Draft bebas diedit | Belum berdampak apa pun |
| Posted tidak bisa diedit | Koreksi dilakukan lewat dokumen pembalik atau penyesuaian |
| Nomor diberikan saat diajukan | Draft memakai nomor sementara, supaya nomor resmi tidak bolong |
| Setiap dokumen menyimpan asalnya | `source_document_type` + `source_document_id` (contoh: GR berasal dari PO) |
| Setiap perubahan status masuk audit | Siapa, kapan, dari status apa ke status apa, dan catatannya |

Nama status khusus per dokumen (contoh: `PARTIALLY_RECEIVED`) adalah turunan dari pola di atas.

---

## 1. Procure-to-Pay (Beli sampai Bayar)

```mermaid
sequenceDiagram
    autonumber
    participant SYS as Sistem (reorder)
    participant PUR as Purchasing
    participant MGR as Manajer/Direktur
    participant SUP as Pabrik
    participant GDG as Gudang DC
    participant AP as Staff AP
    SYS->>PUR: Saran PR (stok < reorder point)
    PUR->>PUR: Buat PR → PO (harga, qty, tgl kirim)
    PUR->>MGR: Ajukan PO
    MGR-->>PUR: Approve (sesuai batas nominal)
    PUR->>SUP: Kirim PO (PDF)
    SUP->>GDG: Barang datang + surat jalan pabrik
    GDG->>GDG: Goods Receipt (cek qty, batch, ED, rusak)
    SUP->>AP: Tagihan (invoice)
    AP->>AP: Supplier Invoice → cocokkan PO × GR × Invoice
    AP->>SUP: Pembayaran (transfer)
```

| Dokumen | Kode | Status khusus | Dampak stok | Dampak akuntansi |
|---|---|---|---|---|
| Purchase Request | `PR` | DRAFT → APPROVED → CONVERTED | – | – |
| Purchase Order | `PO` | DRAFT → PENDING_APPROVAL → APPROVED → PARTIALLY_RECEIVED → RECEIVED → CLOSED | – (hanya "stok dipesan") | – |
| Goods Receipt | `GR` | DRAFT → POSTED | **+ stok** (batch, lokasi) dan update harga pokok | Dr Persediaan / Cr Utang Belum Ditagih (GRNI) |
| Supplier Invoice | `PI` | DRAFT → POSTED → PARTIALLY_PAID → PAID | – | Dr GRNI + Dr PPN Masukan / Cr Utang Usaha (selisih harga → akun selisih) |
| Supplier Payment | `PAY` | DRAFT → POSTED | – | Dr Utang Usaha / Cr Kas/Bank |
| Purchase Return | `PRT` | DRAFT → APPROVED → POSTED | **− stok** | Dr Utang Usaha (atau GRNI) / Cr Persediaan |

**Aturan penting**
- GR boleh **parsial**. PO berstatus `PARTIALLY_RECEIVED` sampai semua baris terpenuhi atau ditutup manual.
- Toleransi qty GR terhadap PO: maks. +0% (tidak boleh terima lebih) kecuali diizinkan per supplier.
- Invoice yang selisih harganya melebihi toleransi (default 1%) wajib approval.

---

## 2. Order-to-Cash Grosir (Jual sampai Terima Uang)

```mermaid
sequenceDiagram
    autonumber
    participant SLM as Salesman/Admin Sales
    participant SYS as Sistem
    participant MGR as Manajer Penjualan
    participant GDG as Gudang DC
    participant DSP as Dispatcher
    participant SPR as Sopir
    participant AR as Staff AR
    SLM->>SYS: Sales Order (pelanggan, item, satuan)
    SYS->>SYS: Harga dari price list, cek stok, cek limit kredit
    alt melebihi limit / ada piutang jatuh tempo
        SYS->>MGR: Minta approval
        MGR-->>SYS: Approve / tolak
    end
    SYS->>SYS: Reservasi stok (FEFO)
    DSP->>GDG: Buat Pick List (gabungan SO, urut rak)
    GDG->>GDG: Picking & packing
    DSP->>SYS: Buat Trip (armada, sopir, urutan drop) + Surat Jalan
    SPR->>SYS: Berangkat → stok keluar
    SPR->>SYS: Bukti terima (foto, nama) / terima sebagian / ditolak
    SYS->>AR: Faktur otomatis dari qty yang diterima
    AR->>SYS: Pelunasan (tunai/transfer/giro), parsial bisa
```

| Dokumen | Kode | Status khusus | Dampak stok | Dampak akuntansi |
|---|---|---|---|---|
| Sales Order | `SO` | DRAFT → PENDING_APPROVAL → CONFIRMED → PARTIALLY_DELIVERED → DELIVERED → CLOSED | Reservasi (stok tersedia berkurang, stok fisik tetap) | – |
| Pick List | `PCK` | OPEN → PICKING → PICKED | Pindah lokasi ke area staging (opsional) | – |
| Delivery Order (Surat Jalan) | `DO` | DRAFT → LOADED → IN_TRANSIT → DELIVERED / PARTIAL / REJECTED | **− stok** saat berangkat (IN_TRANSIT) | Dr HPP / Cr Persediaan |
| Trip | `TRP` | PLANNED → DEPARTED → COMPLETED | – | – |
| Sales Invoice | `SI` | POSTED → PARTIALLY_PAID → PAID / OVERDUE | – | Dr Piutang / Cr Penjualan + Cr PPN Keluaran |
| Customer Receipt | `RCV` | DRAFT → POSTED | – | Dr Kas/Bank / Cr Piutang |
| Sales Return | `SRT` | DRAFT → APPROVED → RECEIVED → POSTED | **+ stok** (lokasi karantina jika rusak) | Dr Retur Penjualan + PPN / Cr Piutang; Dr Persediaan / Cr HPP |

**Aturan penting**
- Barang yang ditolak pelanggan dikembalikan ke gudang dengan dokumen **Return-to-Warehouse** otomatis dari DO.
- Faktur dibuat dari **qty yang benar-benar diterima**, bukan qty SO.
- Limit kredit dihitung dari: piutang terbuka + SO terkonfirmasi yang belum difaktur + SO baru.

---

## 3. Penjualan Retail (Kasir)

```mermaid
flowchart LR
    A[Buka shift<br/>modal kas] --> B[Scan / cari produk]
    B --> C[Harga RETAIL<br/>+ promo otomatis]
    C --> D{Diskon manual?}
    D -- dalam wewenang --> E[Bayar: tunai / QRIS / debit / campuran]
    D -- di atas wewenang --> D2[Approval PIN atasan] --> E
    E --> F[Struk dicetak<br/>stok toko berkurang]
    F --> B
    F --> G[Tutup shift: hitung uang<br/>per pecahan & per metode]
    G --> H[Selisih dicatat<br/>Setoran ke pusat]
    H --> I[Ringkasan harian<br/>diposting ke Accounting]
```

| Dokumen | Kode | Dampak stok | Dampak akuntansi |
|---|---|---|---|
| POS Shift | `SHF` | – | Saat tutup: Dr Kas Toko / Cr Kas Dalam Perjalanan Kasir, selisih masuk Selisih Kas |
| POS Sale | `POS` | **− stok** lokasi toko saat transaksi selesai | Diringkas per shift: Dr Kas/Bank/Piutang EDC / Cr Penjualan Retail + PPN; Dr HPP / Cr Persediaan |
| POS Return | `PRN` | **+ stok** | Kebalikan dari penjualan |
| Cash Deposit | `DEP` | – | Dr Bank / Cr Kas Toko |

**Keputusan:** jurnal kasir **diringkas per shift** (bukan per struk) supaya buku besar tidak membengkak. Detail per struk tetap tersimpan di modul POS dan bisa ditelusuri.

---

## 4. Transfer Antar Gudang (DC → Toko)

```mermaid
stateDiagram-v2
    [*] --> REQUESTED: Kepala Toko minta stok
    REQUESTED --> APPROVED: Kepala Gudang setuju (qty bisa diubah)
    REQUESTED --> REJECTED
    APPROVED --> IN_TRANSIT: Dikirim (stok DC berkurang, stok "dalam perjalanan" bertambah)
    IN_TRANSIT --> RECEIVED: Toko terima penuh
    IN_TRANSIT --> RECEIVED_WITH_VARIANCE: Terima dengan selisih → berita acara
    RECEIVED --> [*]
    RECEIVED_WITH_VARIANCE --> [*]
```

Dampak akuntansi: tidak ada jurnal untuk transfer dalam satu perusahaan, karena nilai persediaan tetap. Selisih saat diterima diposting ke **Beban Selisih Persediaan**.

---

## 5. Stock Opname & Penyesuaian

```mermaid
flowchart LR
    A[Buat sesi opname<br/>pilih lokasi/kategori] --> B[Bekukan snapshot stok sistem]
    B --> C[Hitung fisik<br/>scan per rak]
    C --> D[Bandingkan → daftar selisih]
    D --> E{Selisih > batas?}
    E -- ya --> F[Hitung ulang]
    F --> D
    E -- tidak --> G[Approval Kepala Gudang]
    G --> H[Stock Adjustment POSTED]
```

| Dokumen | Kode | Dampak |
|---|---|---|
| Stock Count | `CNT` | – (hanya pencatatan) |
| Stock Adjustment | `ADJ` | ± stok. Dr/Cr Persediaan ↔ Beban Selisih Persediaan |

Transaksi di lokasi yang sedang dihitung **diblokir** selama status `COUNTING` (opsi: blokir per rak, bukan per gudang).

---

## 6. Tutup Periode Bulanan

| Langkah | Pelaku | Pengecekan sistem |
|---|---|---|
| 1. Semua shift kasir sudah ditutup | Kepala Toko | Tidak ada shift `OPEN` di periode tersebut |
| 2. Semua DO sudah dikonfirmasi | Dispatcher | Tidak ada DO `IN_TRANSIT` lebih dari 3 hari |
| 3. Event akuntansi tidak ada yang gagal | Akuntan | Antrean outbox kosong dan tidak ada error |
| 4. Rekonsiliasi persediaan | Akuntan | Saldo akun Persediaan = nilai stock ledger |
| 5. Rekonsiliasi AR/AP | Akuntan | Saldo akun = total sub-ledger |
| 6. Tutup periode | Manajer Keuangan | Periode terkunci dan transaksi bertanggal di periode itu ditolak |

---

## 7. Matriks posting otomatis (ringkas)

Detail akun dan logikanya ada di [06-model-data](06-model-data.md#5-akuntansi--aturan-posting) dan [modul accounting](../modules/accounting.md).

| Kejadian | Debit | Kredit |
|---|---|---|
| Barang diterima (GR) | Persediaan | Utang Belum Ditagih (GRNI) |
| Tagihan supplier (PI) | GRNI, PPN Masukan | Utang Usaha |
| Bayar supplier | Utang Usaha | Kas/Bank |
| Barang keluar ke pelanggan (DO) | HPP | Persediaan |
| Faktur penjualan (SI) | Piutang Usaha | Penjualan Grosir, PPN Keluaran |
| Pelunasan pelanggan | Kas/Bank | Piutang Usaha |
| Ringkasan shift kasir | Kas Toko, Bank (QRIS/debit) | Penjualan Retail, PPN Keluaran |
| HPP kasir | HPP | Persediaan |
| Penyesuaian stok (kurang) | Beban Selisih Persediaan | Persediaan |
| Selisih kas kasir (kurang) | Beban Selisih Kas | Kas Toko |
