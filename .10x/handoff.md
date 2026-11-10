# Handoff → M3 Purchasing

M2 selesai (branch `feat/m2-inventory`, menunggu merge & tag v0.3.0). Stok dummy sudah ada: gudang pusat GD-CKR dengan batch & ED, 3 toko, min/max 1.569 aturan. M3 dimulai dengan brainstorm: PR → PO (approval PO sudah ada di seed) → GR → tagihan supplier.

Titik sambung dari M2:
- GR memanggil `InventoryFacade.receive(tx, actor, { warehouseId, movementType: 'GR', sourceType: 'GOODS_RECEIPT', sourceId, sourceNo, lines: [{ productId, qtyBase, unitCost, batchNo?, expiryDate? }] })` **di dalam transaksi GR** — rata-rata bergerak otomatis.
- Daftar "perlu dipesan" (`GET /inventory/reorder?onlyNeeded=true`) bisa menjadi sumber saran PR.
- Event `inventory.StockPosted` (nilai per dokumen) dipakai jurnal persediaan di M4.

Pola wajib (M0–M2):
- Modul: `core/<nama>` atau `<modul>` (mis. `purchasing`) dengan schema PostgreSQL sendiri; lintas modul hanya lewat `public/`; aturan boundary sudah mendukung modul tingkat atas.
- Dokumen yang butuh approval: `ApprovalFacade.submit` di transaksi dokumen + `OutboxHandler` untuk `core.ApprovalApproved/Rejected` yang memfilter docType (contoh: `inventory/application/approval.handler.ts`).
- Kode error: `_NOT_FOUND`→404, `_CONFLICT`→409, `_FORBIDDEN`→403; validasi isian → nama lain (422).
- Jangan `Promise.all` di dalam `prisma.tx` (satu koneksi).
- Web: tutup modal sebelum `router.push`; nilai dari cache klien dirender setelah `useHydrated`; `useParams`/`useSearchParams` di dalam `<Suspense>` (page server + komponen klien).
- E2E berjalan dengan `workers: 1`; test menyiapkan datanya sendiri (unik per run).
- Data dummy: `uv run seed-master` lalu `uv run seed-stock` (sekali).
