# ADR-011: Data Hub — impor bertahap (pratinjau → simpan) dengan importer per modul

**Status:** Accepted (2026-11-09)
**Date:** 2026-11-09
**Feature:** m1b-master-data-hub
**Author:** 10x-Team (Architect + Staff Engineer)

## Context
Pemilik akan memasukkan data asli (produk, harga, pelanggan) dari Excel. Kesalahan impor massal pada harga atau master berdampak luas, sehingga pemilik memilih **semua-atau-tidak** dan pratinjau per baris. Data Hub juga harus bisa melayani modul berikutnya (stok awal M2, saldo awal akuntansi M4) tanpa ditulis ulang, dan tetap menghormati batas modul (ADR-001).

## Decision
1. **Alur dua langkah:** `POST /data-hub/imports` (unggah + parse + validasi + rencana) menyimpan **job** berisi baris yang sudah dinormalisasi (`core.import_jobs.rows` jsonb) dan hasil rencana; `POST /data-hub/imports/:id/commit` menghitung ulang rencana di dalam satu transaksi dan menerapkannya. Ada Error atau rencana berbeda dari pratinjau → ditolak (CORE-R22).
2. **Importer per modul:** antarmuka `DataImporter` di shared kernel (`platform/datahub`). Setiap modul pemilik data menyediakan importer di `public/` dan mendaftarkannya ke `DataHubRegistry` (pola sama seperti handler outbox). Modul `core/datahub` hanya mengurus file, job, template, dan ekspor — tidak mengenal tabel modul lain.
3. **Format:** `.xlsx` lewat **exceljs** (baca & tulis, template dengan kolom bertipe teks untuk kode/barcode, baris contoh, dan sheet petunjuk) dan `.csv` (UTF-8, `,` atau `;` dideteksi otomatis). Semua sel dibaca sebagai teks lalu divalidasi Zod per baris.
4. **Batas:** 5 MB, 5.000 baris per file (CORE-R23); unggahan memakai multipart (multer bawaan `@nestjs/platform-express`), disimpan di memori, tidak di disk.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Langsung simpan saat unggah | Sederhana | Tidak ada pratinjau; kesalahan massal langsung masuk | Bertentangan dengan pilihan pemilik (Q3) |
| Simpan file di disk/object storage lalu parse saat commit | Job besar | Butuh storage & pembersihan; parse dua kali | Volume M1b kecil; jsonb cukup |
| SheetJS (xlsx) | Populer | Distribusi npm lama/terbatas, lisensi berubah | exceljs aktif dan cukup |
| Data Hub mengakses tabel semua modul | Satu tempat | Melanggar ADR-001 | Importer per modul menjaga batas |

## Consequences
### Positive
- Modul baru cukup menambah importer; UI Data Hub otomatis menampilkan jenis datanya.
- Pratinjau = hasil yang sama persis dengan simpan (dihitung ulang & dibandingkan).
### Negative
- Job menyimpan salinan baris (≤ 5.000) di jsonb; job lama perlu dibersihkan (TD).
### Risks
- File sangat lebar/berformat aneh → error parse ramah pengguna; batas ukuran mencegah memori habis.

## Dependencies
ADR-001, ADR-003. Dipakai M2 (stok awal), M4 (saldo awal), M8.
