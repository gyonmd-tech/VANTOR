# ADR-010: Mesin approval generik dan penomoran dokumen tanpa celah

**Status:** Accepted (2026-11-09)
**Date:** 2026-11-09
**Feature:** m1a-admin-foundation
**Author:** 10x-Team (Architect + DBA)

## Context
Hampir semua dokumen (PO, SO melebihi limit, diskon, jurnal manual, penyesuaian stok) butuh approval berbasis aturan dan nomor resmi berurutan per cabang & periode. Kalau tiap modul membuat sendiri, aturannya tidak seragam dan admin tidak bisa mengaturnya dari satu tempat.

## Decision
### Approval
- Tabel `core.approval_rules` (doc_type, level, approver_role_id, min_amount nullable, branch_id nullable, is_active), `core.approval_requests` (doc_type, doc_id, doc_no, amount, branch_id, requester_id, status, current_level, summary jsonb), `core.approval_steps` (request_id, level, approver_role_id, status, decided_by, decided_at, note).
- **Facade publik `ApprovalFacade`** (di `core/approvals/public`): `submit(tx, input)` dipanggil di dalam transaksi dokumen pemilik → mengembalikan `AUTO_APPROVED` atau `PENDING`; `cancel(tx, …)`.
- Keputusan dibuat oleh penyetuju lewat API approval (bukan modul pemilik). Hasil akhir diumumkan lewat **outbox event** `core.ApprovalApproved` / `core.ApprovalRejected` berisi `docType` & `docId`; modul pemilik memasang handler untuk doc_type miliknya dan mengubah status dokumennya (idempoten).
- Status request: `PENDING → APPROVED | REJECTED | CANCELLED`, plus `AUTO_APPROVED`.

### Penomoran
- `core.document_formats` (doc_type, pattern, reset_period) + `core.document_sequences` (company_id, doc_type, branch_id, period_key, last_no) dengan **UPSERT atomik** `INSERT … ON CONFLICT DO UPDATE SET last_no = last_no + 1 RETURNING last_no` di dalam transaksi dokumen. Rollback transaksi mengembalikan nomor → **tanpa celah**; baris sequence terkunci sampai commit sehingga paralel aman.
- Pattern token: `{TYPE}`, `{BRANCH}`, `{YYYY}`, `{YY}`, `{MM}`, `{SEQ:n}`. Fungsi format murni di domain (diuji unit).

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Approval di tiap modul | Sederhana per modul | Tidak seragam, tidak bisa diatur admin | Bertentangan dengan tujuan Administrasi |
| Workflow engine eksternal (Temporal, Camunda) | Sangat kuat | Infrastruktur & kurva belajar besar | Aturan approval ERP ini linear per level |
| Panggilan sinkron balik ke modul pemilik saat diputuskan | Status langsung berubah | Core bergantung pada modul bisnis (melanggar ADR-001) | Event menjaga arah ketergantungan |
| `SEQUENCE` PostgreSQL untuk nomor | Cepat | Bisa bercelah (tidak ikut rollback), sulit per cabang/periode | Nomor dokumen akuntansi harus tanpa celah |

## Consequences
### Positive
- Satu tempat mengatur siapa menyetujui apa; nomor dokumen konsisten di semua modul.
### Negative
- Status dokumen pemilik berubah secara eventual (detik) setelah keputusan approval.
- Sequence per (jenis, cabang, periode) adalah titik serialisasi; cukup untuk volume distributor (puluhan dokumen/menit).
### Risks
- Peran penyetuju dihapus saat masih ada request pending → peran yang dipakai aturan tidak bisa dihapus (CORE-R11).

## Dependencies
ADR-001, ADR-005 (outbox). Dipakai Purchasing (M3), Sales (M5), Accounting (M4), Inventory (M2).
