# Senior Engineer — M4 (2026-11-10)
- **Posting:** `PostingRules.forEvent(event, ctx)` murni → `{date, description, source, lines[{mappingKey|accountId, branchId, partnerId, debit, credit}]}`; `PostingService.post(tx, draft, eventId)` → periode (alihkan bila CLOSED), resolve akun, cek seimbang, nomor JU, insert. Dilewati bila `source_event_id` sudah ada.
- **Replay:** baca `core.outbox_events` PROCESSED (tipe yang dijurnal) per 200, satu transaksi per batch; tidak menyentuh status outbox.
- **Tagihan:** `PurchasingFacade.invoiceForPosting(tx, id)` → tanggal, PKP, per baris: nilai GR (qty × harga pokok GR per satuan, PPN termasuk bila non-PKP), nilai tagihan, cabang. Selisih = Selisih Harga Beli.
- **Retur:** `PurchasingFacade.returnForPosting` → nilai per baris dibagi bagian belum ditagih (GRNI) vs sudah ditagih (AP + ap_item nota debit).
- **Pembayaran:** lock ap_items `FOR UPDATE`; alokasi ≤ sisa; status tagihan diubah lewat facade di transaksi yang sama.
- **Laporan:** agregasi SQL per akun × cabang × periode di `journal_lines` (indeks `(company_id, entry_date)`, `(account_id)`), saldo L/R berjalan ke Laba Ditahan saat neraca.
- **Bagian rawan:** urutan replay vs event baru yang masuk bersamaan (idempoten unik → aman), pembulatan GRNI, zona waktu tanggal.
