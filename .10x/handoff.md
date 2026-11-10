# Handoff → M4 Accounting

M3 selesai (branch `feat/m3-purchasing` di atas `feat/design-polish`, menunggu merge & tag v0.4.0). Data dummy pembelian sudah ada: `uv run seed-purchasing` membuat 18 PO di semua status, GR, dan tagihan.

Titik sambung dari M3 untuk jurnal otomatis:
- `purchasing.GoodsReceived` (per GR: nilai diterima tanpa PPN) → Persediaan / Utang Belum Ditagih (GRNI). Bonus bernilai 0.
- `purchasing.SupplierInvoiceReady` (tagihan READY: subtotal, PPN masukan, total, jatuh tempo) → GRNI + PPN Masukan / Utang Usaha (AP). Selisih harga yang disetujui → selisih harga pokok.
- Retur pembelian (`RET` di buku stok) → kebalikan GRNI atau nota debit bila sudah ditagih.
- `inventory.StockPosted` tetap sumber nilai pergerakan stok.

Pola wajib (M0–M3):
- Modul `core/<nama>` atau `<modul>` dengan schema PostgreSQL sendiri; lintas modul hanya lewat `public/` (contoh baru: `PartnersFacade`, `InventoryFacade.issueExact`).
- Dokumen dengan approval: `ApprovalFacade.submit` di transaksi dokumen + `OutboxHandler` yang memfilter docType dan idempoten berdasarkan status.
- Kode error: `_NOT_FOUND`→404, `_CONFLICT`/`_DUPLICATE_`→409, `_FORBIDDEN`→403, lainnya 422.
- Jangan `Promise.all` di dalam `prisma.tx`. Migrasi: `prisma migrate diff` → folder → `migrate deploy` (jangan reset).
- Web: tutup modal sebelum `router.push`; nilai cache klien setelah `useHydrated`; hook URL dan `new Date()` di komponen klien dibungkus `<Suspense>` dari page server; pakai komponen design system (`Dropdown`, `DateInput`, kit).
- E2E `workers: 1`; data dibuat per run.
- Data dummy berurutan: `seed-master` → `seed-stock` → `seed-purchasing`.
