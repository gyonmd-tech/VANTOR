# Handoff → M6 Distribusi

M5 selesai (branch `feat/m5-sales`, menunggu merge & tag v0.6.0). Data dev: ± 40 SO, surat jalan, faktur, pelunasan, setoran, retur (`seed-sales`).

Titik sambung untuk M6 (ADR-019 §5):
- Surat jalan M5 (`sales.deliveries`, status DRAFT → IN_TRANSIT → DELIVERED/PARTIAL/REJECTED) adalah dokumen yang dibawa trip. M6 menambah **pick list** (gabungan beberapa DO, urut rak dari `picks`/reservasi), **trip** (armada, sopir, urutan drop) dan **halaman sopir** yang memanggil aksi yang sama: `POST /sales/deliveries/:id/depart` dan `/confirm` (bisa dipindah ke service distribusi lewat facade sales).
- Reservasi per baris SO ada di `sales.so_reservations`; `InventoryFacade.issueReserved` mengeluarkan stok dari reservasi.
- Barang ditolak kembali lewat movement RTW ke rak staging; faktur otomatis saat konfirmasi.

Pola wajib (M0–M5): facade `public/`, approval via event idempoten, kode error → HTTP, migrasi `migrate diff` + `deploy` (+ SQL manual untuk trigger/CHECK), kunci izin 3 bagian, API dev perlu build `dist` + restart, Zod 4 `.optional()` di luar union, web: Suspense untuk hook URL/tanggal, jangan setState langsung di effect, E2E `workers: 1`.
Data dummy berurutan: `seed-master` → `seed-stock` → `seed-purchasing` → `accounting:replay` → `seed-accounting` → `seed-sales`.
