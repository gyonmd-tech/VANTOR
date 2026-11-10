# Handoff → M5 Sales Grosir + AR

M4 selesai (branch `feat/m4-accounting`, menunggu merge & tag v0.5.0). Buku besar dev sudah dibangun dari semua kejadian (replay) dan berisi biaya operasional 3 bulan (`seed-accounting`).

Titik sambung untuk M5:
- Tambah aturan ke mesin posting (`accounting/domain/posting.ts` + `EventPoster`): DO/pengiriman → HPP / Persediaan (dari `inventory.StockPosted` movement DO), faktur penjualan → Piutang / Penjualan Grosir + PPN Keluaran, pelunasan → Kas/Bank / Piutang.
- Sub-ledger piutang meniru `ap_items` (tabel `ar_items`, pola pembayaran = `SupplierPayment`).
- Tanggal dokumen penjualan dicek `AccountingFacade.assertPeriodOpen`.
- Pemetaan kunci baru: AR, SALES_WHOLESALE, VAT_OUT, COGS (akun sudah ada di COA seed).

Pola wajib (M0–M4):
- Modul `core/<nama>` atau `<modul>` dengan schema sendiri; lintas modul lewat `public/` facade.
- Dokumen dengan approval: `ApprovalFacade.submit` + handler event idempoten per status.
- Kode error: `_NOT_FOUND`→404, `_CONFLICT`/`_DUPLICATE_`→409, `_FORBIDDEN`→403, lainnya 422.
- Migrasi: `prisma migrate diff` → folder → `migrate deploy` (jangan reset); trigger SQL ditambahkan manual ke migration.sql.
- API dev (`pnpm --filter @vantor/api start`) tidak me-watch: build `dist` + restart setelah ubah kode.
- Zod 4: field opsional pakai `.optional()` di luar `union`.
- Web: Suspense di page server untuk hook URL/`new Date()`, komponen design system, E2E `workers: 1`.
- Data dummy berurutan: `seed-master` → `seed-stock` → `seed-purchasing` → `accounting:replay` → `seed-accounting`.
