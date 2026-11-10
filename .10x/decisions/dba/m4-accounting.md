# DBA — M4 Accounting (2026-11-10)
- Migrasi `20261110120000_m4_accounting`: schema `accounting` (13 tabel) + kolom `purchasing.purchase_return_lines.qty_invoiced_part`.
- Trigger: `journal_lines_balanced` (CONSTRAINT TRIGGER DEFERRABLE INITIALLY DEFERRED → Σ debit = Σ kredit per entri saat commit), `journal_entries_period_open` (tolak insert ke periode CLOSED), `journal_lines_immutable` (baris jurnal tidak bisa diubah); CHECK satu sisi per baris.
- Indeks: `journal_lines (company_id, account_id, entry_date)` untuk buku besar/neraca saldo, `(company_id, entry_date, branch_id)` untuk laporan per cabang; `journal_entries.source_event_id` UNIQUE (idempotensi); `ap_items (kind, source_id)` UNIQUE.
- Baris jurnal menyimpan salinan `company_id` & `entry_date` agar laporan tidak perlu join ke header.
- Uang `numeric(18,2)`.
