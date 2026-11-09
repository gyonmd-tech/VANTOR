# SDE — M1b Master Data & Data Hub (2026-11-09)

## Yang dibangun
| Area | API | Web |
|---|---|---|
| Kategori & merek | `catalog/categories|brands` (di modul products) | `/admin/catalog` |
| Satuan & barcode | `PUT/DELETE products/:id/uoms`, `POST/DELETE products/:id/barcodes`, `validateUoms` (CORE-R17) | panel di `/products/:id` |
| Produk | kategori/merek berelasi, harga retail awal opsional, harga berlaku di daftar | form tambah/ubah baru |
| Mitra & alamat | modul `core/partners` (profil pelanggan/supplier, alamat, `normalizePrimary`) | `/admin/partners` |
| Harga | modul `core/pricing` (`PricingFacade.resolve/retailPrices/setPrice`, riwayat, jadwal, batal jadwal) | `/admin/prices`, riwayat di produk |
| Data Hub | `platform/datahub` (kontrak importer, registry, parser sel) + `core/datahub` (xlsx/csv, job, commit, ekspor, riwayat) + 4 importer | `/admin/data-hub` |
| Data dummy | `uv run seed-master` → 800 produk, 12 supplier, 300 pelanggan, 372 alamat, 4.434 harga lewat Data Hub API (~6 detik) | — |

## Migrasi data
`20261109090000_m1b_master_data`: DDL Prisma + SQL tulisan tangan (kategori dari teks lama, satuan dasar, barcode, daftar harga, harga retail) sebelum DROP kolom lama. Diverifikasi: 14 produk lama tetap punya kategori & harga.

## Deviasi
| Rencana | Kenyataan | Alasan |
|---|---|---|
| `prisma migrate dev` | `migrate diff --script` + SQL manual + `migrate deploy` | migrate dev menolak lingkungan non-interaktif saat ada perubahan berisiko |
| Kategori/merek modul sendiri | bagian modul `products` | sangat dekat dengan produk; tidak ada aturan lintas modul |

## Bug ditemukan & diperbaiki
1. **Impor 4.434 harga gagal** (batas transaksi Prisma 5 detik) → transaksi Data Hub 120 detik + `createMany` per 1.000 baris. Kegagalan membuktikan semua-atau-tidak bekerja (0 harga tersimpan).
2. `brandId` pada update parsial berubah jadi `null` (menghapus merek) → kosong = tidak berubah, `''`/`null` = hapus.
3. Query harga retail sempat membaca tabel `products` (lintas modul) → pasangan (produk, satuan) dikirim pemanggil (`unnest`).
4. Lint: `setState` sinkron di effect (halaman harga) → nilai turunan.

## Tech debt
| ID | Hutang | Kapan |
|---|---|---|
| TD-10 | Halaman admin client-only tidak punya judul tab spesifik ("Administrasi") | Saat shadcn/TD-3 |
| TD-11 | Urutan daftar harga per product_id (urut waktu dibuat), bukan kode produk | M8 (analitik) |
| TD-12 | Job impor lama tidak dibersihkan (salinan baris ≤ 5.000 di jsonb) | M7 (ops) |
| TD-13 | Satuan yang dihapus dari file impor tidak ikut dihapus (sengaja aditif) — dokumentasikan di template | — |
