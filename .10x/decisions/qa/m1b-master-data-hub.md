# QA — M1b (2026-11-09)
| Lapisan | Jumlah | Hasil |
|---|---|---|
| Unit domain-kit / contracts / API | 14 / 25 / 71 | lulus |
| Integration (PostgreSQL) | 38 (+11 M1b: katalog, satuan/barcode, harga bertanggal, mitra/alamat, Data Hub xlsx+csv, pratinjau basi, round-trip ekspor→impor, 403) | lulus |
| E2E | 5 (+1 Data Hub: file error → perbaiki → simpan; produk: kategori + satuan DUS + riwayat harga) | lulus |
| Python | 4 (EAN-13, harga, determinisme & konsistensi dataset) | lulus |
| Uji volume | impor dummy 800/312/372/4.434 baris lewat API | lulus (setelah perbaikan timeout) |

Kriteria terima spec M1b: semua terpenuhi (lihat `.10x/reviews/2026-11-09-m1b-review.md`).
