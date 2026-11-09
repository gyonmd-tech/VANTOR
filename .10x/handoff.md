# Handoff → M2 Inventory

M1b selesai (v0.2.0). Data master realistis sudah ada (800 produk dengan satuan & barcode, 12 supplier, 300 pelanggan, harga 3 daftar). M2 dimulai dengan brainstorm (riset kasus gudang): stock ledger, batch & kedaluwarsa (FEFO), transfer DC → toko, stock opname, moving average (ADR-004), **stok awal lewat Data Hub** (importer baru `stocks`).

Pola wajib (M0–M1b):
- Modul di `core/<nama>` atau `<modul>` dengan `public/` (facade, permissions, events); izin di `src/modules/permissions.ts`.
- Data Hub: importer baru = implementasi `DataImporter` + `registry.register(this)` di `onModuleInit` + entry di `DATAHUB_ENTITIES`.
- Operasi massal: `prisma.tx(fn, { timeoutMs })` dan insert batch.
- Kontrak: skema form menerima output-nya sendiri (`roundtrip.test.ts`); update parsial membedakan "tidak dikirim" vs "dikosongkan".
- Web: `components/kit.tsx`; `useForm<Input, unknown, Output>` + `useId()`; input ber-`datalist` = role combobox di E2E.
- Data dummy: `cd services/data && uv run seed-master` (idempoten).
