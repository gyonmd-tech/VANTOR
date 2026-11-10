# ADR-017: Mesin posting jurnal dari event + pemutar ulang

**Status:** Accepted (2026-11-10)
**Feature:** m4-accounting
**Author:** 10x-Team (Architect + Staff Engineer)

## Context
Hampir semua jurnal harus otomatis dari kejadian operasional (ADR-005 outbox). Modul stok & pembelian sudah menerbitkan event sejak M2/M3 dan event tersimpan (PROCESSED) bersama payload dan waktunya. Pemilik memilih (Q1 B) agar buku besar dibangun dari semua kejadian lama dengan tanggal aslinya. Pergerakan stok GR/RET juga menerbitkan `inventory.StockPosted`, sehingga ada risiko terjurnal dua kali.

## Decision
1. **Satu mesin posting** di modul `accounting`: `PostingRules` murni (event → draf jurnal) + `PostingService` (cari akun dari pemetaan, cabang, periode, nomor JU, simpan). Handler outbox `AccountingEventHandler` memanggilnya untuk event baru; **pemutar ulang** memanggil fungsi yang sama untuk event PROCESSED lama (urut `occurred_at, id`).
2. **Idempoten:** `journal_entries.source_event_id` UNIQUE; posting dilewati bila sudah ada.
3. **Matriks:**

| Event | Debit | Kredit |
|---|---|---|
| `inventory.StockPosted` OPENING | Persediaan (per cabang) | Ekuitas Saldo Awal |
| `inventory.StockPosted` ADJ (opname & penyesuaian) | Persediaan / Beban Selisih Persediaan (sesuai tanda) | sebaliknya |
| `inventory.StockPosted` TRF_OUT/TRF_IN/MOVE | Persediaan cabang naik | Persediaan cabang turun (dilewati bila semua satu cabang) |
| `inventory.StockPosted` GR/RET | — dilewati (dijurnal dari event pembelian) | |
| `purchasing.GoodsReceived` | Persediaan | GRNI |
| `purchasing.PurchaseReturned` | GRNI (bagian belum ditagih) + Utang Usaha (bagian sudah ditagih → nota debit) | Persediaan |
| `purchasing.SupplierInvoiceReady` | GRNI (nilai GR atas qty ditagih) + PPN Masukan (PKP) ± Selisih Harga Beli | Utang Usaha |
| `accounting.SupplierPaymentPosted` (internal) | Utang Usaha + Biaya Admin Bank | Bank + Potongan Pembelian |
| Bukti kas/bank, jurnal manual | dibuat langsung oleh dokumennya (bukan event) | |

4. **Data yang tidak ada di payload lama** (tanggal tagihan, nilai GR per baris tagihan, bagian retur yang sudah ditagih) diambil lewat **`PurchasingFacade` (baca)** di dalam transaksi posting — dokumen sumber tidak berubah setelah POSTED, jadi hasilnya sama saat diputar ulang.
5. **Cabang** per baris: gudang → cabang (`InventoryFacade.warehouseBranches`); event tanpa gudang memakai `event.branchId` atau cabang HO.
6. **Tanggal jurnal:** tanggal dokumen bila ada (tagihan), selain itu `occurredAt` dalam zona Asia/Jakarta.
7. **Kegagalan:** pemetaan akun kosong/akun tidak postable → error → event dicoba ulang lalu FAILED (outbox) dan menghalangi tutup periode.

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Modul sumber menulis jurnal langsung (panggil facade akuntansi di transaksi dokumen) | Konsisten seketika | Modul operasional bergantung pada akuntansi; kegagalan akun membatalkan transaksi gudang | Melanggar ADR-005; gudang tidak boleh berhenti karena COA |
| Jurnal GR dari `StockPosted` saja | Satu sumber stok | Tidak tahu supplier/GRNI; retur perlu info tagihan | Event pembelian lebih kaya |
| Payload event diperkaya & event lama dimigrasi | Handler tanpa query | Mengubah event historis (immutable) | Event lama tidak diubah; facade baca cukup |
| Saldo awal snapshot (Q1 A) | Sederhana | Riwayat tidak terjurnal | Ditolak pemilik |

## Consequences
### Positive
- Buku besar selalu bisa dibangun ulang dari event; replay sekaligus menjadi uji idempotensi.
- Modul operasional tetap tidak tahu akuntansi.
### Negative
- Posting tagihan/retur membaca data pembelian (facade) — ketergantungan baca accounting → purchasing.
- Jurnal tertinggal ± 1 detik dari dokumen (eventual).
### Risks
- Pembulatan: nilai GR atas qty ditagih vs nilai GR asli bisa beda sen → selisih dimasukkan ke Selisih Harga Beli; diuji dengan rekonsiliasi GRNI.
- Replay ribuan event: dijalankan per batch dalam transaksi kecil.

## Dependencies
- ADR-005 (outbox), ADR-013/014 (stok), ADR-016 (3-way match), ADR-018 (periode).
- M5/M7 akan menambah aturan (SI, POS) ke matriks yang sama.
