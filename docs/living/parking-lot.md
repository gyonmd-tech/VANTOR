# Parking Lot (Ide yang Ditunda)

**Dokumen hidup.** Setiap ide yang muncul **di luar milestone aktif** ditulis di sini dulu, bukan langsung dikerjakan.
Ide ditinjau saat review milestone: dijadwalkan ke milestone tertentu, tetap di sini, atau dibuang.

| Tanggal | Ide | Modul | Nilai (1–3) | Usaha (1–3) | Keputusan |
|---|---|---|---|---|---|
| 2026-11-08 | HR & Payroll (absensi, gaji, BPJS, PPh 21) | hr | 3 | 3 | Ekspansi setelah v1 |
| 2026-11-08 | Manufaktur (BOM, perintah produksi) | mfg | 2 | 3 | Ekspansi |
| 2026-11-08 | POS offline (IndexedDB + sinkronisasi) | pos | 3 | 3 | Setelah v1 stabil (lihat ADR-006) |
| 2026-11-08 | Integrasi e-Faktur / Coretax | accounting | 3 | 3 | Saat dipakai perusahaan nyata |
| 2026-11-08 | Aplikasi salesman: kunjungan, GPS check-in, order offline | sales | 2 | 3 | Ekspansi |
| 2026-11-08 | Integrasi QRIS dinamis / payment gateway | pos | 2 | 2 | Ekspansi |
| 2026-11-08 | Aset tetap & penyusutan | accounting | 2 | 2 | Ekspansi |
| 2026-11-08 | Optimasi rute pengiriman | distribution | 2 | 3 | Ekspansi |
| 2026-11-08 | Portal pelanggan grosir (order mandiri, cek tagihan) | sales | 2 | 2 | Ekspansi |
| 2026-11-08 | Multi-company + konsolidasi | core | 2 | 3 | Struktur sudah disiapkan (`company_id`) |
| 2026-11-08 | Prototipe visual Office 3D (layout & aset, tanpa backend) | office-3d | 2 | 2 | Boleh dikerjakan kapan saja sebagai sampingan |
| 2026-11-08 | Program loyalitas member toko | pos | 1 | 2 | Ekspansi |
| 2026-11-10 | Reservasi stok untuk SO (`qty_reserved`, `reserve/release`) | inventory | 3 | 2 | M5 (Sales Grosir) |
| 2026-11-10 | Saran PR otomatis dari daftar "perlu dipesan" | purchasing | 2 | 1 | M3 |
| 2026-11-10 | Kamera HP sebagai scanner barcode (BarcodeDetector) | inventory | 2 | 2 | Saat dipakai lapangan |
| 2026-11-10 | Naikkan actions CI ke versi Node 24 (checkout/setup-node/pnpm action v4 masih Node 20, ada peringatan deprecation) | devops | 1 | 1 | Awal M3 |
| 2026-11-10 | Pembayaran massal banyak supplier & giro mundur | accounting | 2 | 2 | Setelah M5 |
| 2026-11-10 | Rekonsiliasi bank (centang mutasi rekening koran) | accounting | 2 | 2 | Setelah M5 |
| 2026-11-10 | Alokasi biaya kantor pusat ke toko (laba bersih per toko) | accounting | 2 | 2 | M8 |
| 2026-11-10 | Jurnal penutup akhir tahun (L/R → laba ditahan) | accounting | 2 | 1 | Sebelum demo tahunan |
| 2026-11-11 | Status "pelanggan ditahan" (blokir SO baru) | sales | 2 | 1 | Setelah M6 |
| 2026-11-11 | Tolakan giro (kembali jadi piutang + biaya) | sales | 2 | 2 | Setelah M6 |
| 2026-11-11 | Komisi salesman | sales | 2 | 2 | M8 |
| 2026-11-11 | Pengambilan grosir di toko (tanpa pengiriman) | sales | 2 | 2 | M7 |
| 2026-11-11 | Bundling promo lintas produk | pricing | 1 | 2 | M7 |
| 2026-11-11 | Lepas otomatis reservasi SO yang lama tidak dikirim | sales | 2 | 1 | M6 |
| 2026-11-11 | Modul Karyawan/HRD: papan kartu profil karyawan aktif bergaya pipeline (pakai identitas profil) | hr | 2 | 3 | Setelah M8 |
| 2026-11-11 | Tipografi brand kit (Inter + JetBrains Mono) & radius kecil 6–12 px — palet sudah diterapkan | web | 1 | 2 | Setelah disetujui |
| 2026-11-11 | Permintaan reset kata sandi dari halaman masuk ke Admin IT (notifikasi) | core | 1 | 2 | Saat modul notifikasi |
| 2026-11-13 | Deploy demo ke VPS (HTTPS, domain, backup) — M7 Q7 A memilih Docker Compose lokal | devops | 2 | 2 | Setelah M7c |
| 2026-11-13 | QRIS dinamis (nominal di QR, notifikasi bayar otomatis) | pos | 2 | 3 | Setelah M7c |
| 2026-11-13 | Adapter EDC vendor (integrasi nominal ke mesin EDC) | pos | 2 | 3 | Setelah M7c |
| 2026-11-13 | Penjualan voucher/gift card (voucher kini hanya dari refund) | pos | 1 | 2 | Setelah M7 |
| 2026-11-13 | Pembulatan tunai ke Rp 100 (TD-31) | pos | 2 | 1 | M7b |
| 2026-11-13 | Program poin/member pelanggan ritel | pos | 2 | 3 | Setelah M8 |
| 2026-11-13 | `next build` di CI (build produksi sempat rusak tanpa ketahuan) + uji reload offline kasir di CI | devops | 3 | 1 | Segera (M7c) |
