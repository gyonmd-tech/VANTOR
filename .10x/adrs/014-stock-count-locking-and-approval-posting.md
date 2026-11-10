# ADR-014: Kunci opname per rak dan posting dokumen stok lewat event approval

**Status:** Accepted (2026-11-09)
**Date:** 2026-11-09
**Feature:** m2-inventory
**Author:** 10x-Team (Architect + Staff Engineer)

## Context
Pemilik memilih opname yang mengunci **per rak** (Q3). Penyesuaian stok (termasuk selisih opname & transfer) harus melalui approval ADJ (M1a). Mesin approval tidak boleh memanggil modul bisnis langsung (ADR-010).

## Decision
1. **Kunci rak:** tabel `inventory.location_locks (location_id PK, count_id)`. Membuat sesi opname memasukkan kunci (gagal bila rak sudah dikunci sesi lain). Setiap pergerakan stok memeriksa kunci di dalam transaksi yang sama (INV-R05). Kunci dilepas saat opname POSTED atau CANCELLED.
2. **Penyesuaian sebagai satu-satunya jalur koreksi:** opname dan selisih transfer membuat dokumen `stock_adjustments` (sumber COUNT / TRANSFER / MANUAL) lalu `ApprovalFacade.submit(docType 'ADJ', amount = |nilai|)`. `AUTO_APPROVED` → langsung diposting; `PENDING` → menunggu.
3. **Posting lewat event:** handler outbox modul inventory untuk `core.ApprovalApproved`/`Rejected` dengan `docType = 'ADJ'` memposting/menolak penyesuaian secara idempoten (status dicek dulu). Opname mengikuti status penyesuaiannya (POSTED → buka kunci; REJECTED → kembali COUNTING).

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Kunci seluruh gudang | Sederhana | Operasional berhenti | Pemilik memilih per rak |
| Tanpa kunci, koreksi pergerakan selama hitung | Tanpa gangguan | Rawan salah bila barang dipindah fisik | Akurasi lebih penting |
| Approval memanggil inventory sinkron | Instan | Core bergantung pada modul bisnis | Melanggar ADR-001/010 |

## Consequences
### Positive
- Satu jalur koreksi stok yang selalu diaudit & disetujui; pola yang sama dipakai modul berikutnya (PO M3).
### Negative
- Posting setelah approval bersifat eventual (detik).
### Risks
- Event approval gagal diproses → penyesuaian tertahan; terlihat & bisa diulang di Analitik Sistem.

## Dependencies
ADR-004, ADR-005, ADR-010, ADR-013.
