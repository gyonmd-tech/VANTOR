# ADR-020: Pelunasan pelanggan, giro, dan penagihan salesman

**Status:** Accepted (2026-11-11) · **Feature:** m5-sales · **Author:** 10x-Team (Architect + Staff Engineer)

## Context
Pemilik memilih (Q3 C): pelunasan di kantor (tunai/transfer, banyak faktur, sebagian), giro, dan salesman menagih di lapangan lalu menyetor. Uang yang belum sampai ke kantor dan giro yang belum cair tidak boleh tampak sebagai saldo bank.

## Decision
1. **Sub-ledger piutang `sales.ar_items`** meniru `accounting.ap_items` (INVOICE positif, CREDIT_NOTE negatif dari retur), dikelola modul `sales` (pemilik dokumen); Accounting merekonsiliasi lewat `SalesFacade.arOutstanding(asOf)` di checklist tutup buku.
2. **Satu dokumen pelunasan (RCV)** dengan `method` CASH | TRANSFER | GIRO dan `collector` (null = kantor, atau id salesman). Uang masuk ke **rekening kas** (`accounting.cash_accounts`):
   - kantor: rekening kas/bank yang dipilih;
   - giro: rekening sistem **GIRO** (akun 1-1250 Giro Diterima) — nomor, bank, tanggal jatuh tempo giro disimpan;
   - salesman: rekening **Kas Salesman** miliknya (akun turunan 1-1160.nn, dibuat otomatis pertama kali).
   Jurnal: Dr rekening tsb / Cr Piutang. Pelunasan langsung POSTED (tanpa approval).
3. **Alokasi** default ke faktur tertua (SAL-R06), bisa diubah; nota kredit (saldo kredit) ikut dialokasikan bernilai negatif — total alokasi = uang diterima.
4. **Pencairan giro** memakai bukti kas TRANSFER M4 (GIRO → bank) — tanpa fitur baru. Daftar "giro jatuh tempo" dari RCV metode GIRO yang belum dicairkan (penanda `clearedBy` = id bukti kas).
5. **Setoran salesman (DEP):** Staf Keuangan memilih salesman → daftar tagihan lapangan belum disetor → uang diterima ke rekening kantor. Jurnal: Dr rekening kantor (+ Dr Beban Selisih Kas bila kurang, alasan wajib) / Cr Kas Salesman. Giro yang dibawa salesman dipindahkan ke rekening GIRO (Dr Giro Diterima / Cr Kas Salesman).
6. Jurnal pelunasan & setoran dibuat lewat `LedgerService` (diekspos sebagai `AccountingFacade.postDocument`), sama seperti dokumen keuangan M4; faktur, DO, retur lewat event (ADR-017).

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Pelunasan dimiliki modul accounting | Satu tempat untuk uang | Accounting harus tahu faktur, salesman, giro | Sales pemilik piutang; accounting cukup jurnal & rekonsiliasi |
| Giro langsung ke bank | Sederhana | Saldo bank salah sebelum cair | Ditolak |
| Tagihan salesman dicatat saat setor saja | Tanpa akun Kas Salesman | Piutang tetap terbuka padahal uang sudah diterima; tidak ada jejak uang di tangan salesman | Risiko kecurangan |

## Consequences
- (+) Saldo bank selalu uang nyata; uang di salesman & giro terlihat per orang/per lembar.
- (−) Rekening kas sistem (GIRO, Kas Salesman) perlu disembunyikan dari pilihan bukti kas biasa kecuali untuk pencairan.
- Tolakan giro (balik ke piutang) → parking lot.

## Dependencies
ADR-017 (posting), ADR-018 (periode: tanggal RCV/DEP dicek), M4 cash accounts.
