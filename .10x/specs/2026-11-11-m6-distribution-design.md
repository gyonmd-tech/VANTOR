# Spec: M6 — Distribusi

**Tanggal:** 2026-11-11 · **Status:** Menunggu review pemilik · **Feature slug:** `m6-distribution` · **Rilis:** v0.7.0 (satu rilis, Q7 A)
**Keputusan brainstorm:** Q1 **C** sopir login di `/driver` + Dispatcher boleh mengonfirmasi atas nama sopir; Q2 **C** pick list → stok pindah ke STAGING + ganti batch/rak (reservasi ikut pindah) + tandai kurang; Q3 **C** sopir menagih tunai/giro ke Kas Sopir + pelanggan COD wajib bayar saat terima; Q4 **C** trip membawa DO + transfer toko + muatan balik (jemput retur & PO); Q5 **C** bukti terima foto + nama + tanda tangan + GPS + mode offline; Q6 **C** uang jalan + biaya (foto struk, approval ≥ batas) + Tutup trip (setoran & selisih); Q7 **A** satu rilis.
**Dasar:** docs/modules/distribution.md, foundation/04 §2, ADR-019 (reservasi & DO sederhana), ADR-020 (penagihan lapangan & setoran), ADR-013/014 (stok), ADR-017/018 (posting & periode), ADR-022/023/024 (baru).

## Scope
| # | Fitur | Isi |
|---|---|---|
| D1 | Master & peran | `core.vehicles` (kode, nopol, jenis, cabang, kapasitas dus & kg, aktif); `core.employees` (nama, telepon, jabatan DRIVER/HELPER/lainnya, cabang, `user_id` opsional, aktif); `customer_profiles.cod`; peran **Dispatcher** & **Sopir**; menu Armada & kru |
| D2 | Pick list (PCK) | Dispatcher memilih DO DRAFT dari satu gudang → pick list; baris per reservasi (batch × rak), urut kode rak. Per baris: **diambil** (rak → STAGING), **ganti** batch/rak (produk & gudang sama, belum ED, tersedia; reservasi pindah; alasan wajib), **kurang** (qty DO dikurangi, reservasi sisa dilepas, SO tetap bersisa). Semua baris selesai → PICKED, DO "siap muat". Batal → stok STAGING kembali ke rak asal. Status OPEN → PICKING → PICKED / CANCELLED |
| D3 | Trip (TRP) | Armada, sopir, kenek, tanggal, uang jalan. Drop: DO siap muat, transfer toko APPROVED, retur penjualan APPROVED (jemput), PO APPROVED/PARTIAL bertanda "dijemput armada" (jemput). Urutan drop dapat diubah. Muatan vs kapasitas → peringatan (tidak memblokir). Status PLANNED → DEPARTED → RETURNED → SETTLED (+ CANCELLED dari PLANNED) |
| D4 | Berangkat | Wajib online; satu transaksi: DO → IN_TRANSIT (stok keluar dari STAGING, HPP seperti M5), transfer → SHIPPED, uang jalan Kas Kantor → Kas Sopir. Oleh sopir trip itu atau Dispatcher |
| D5 | Konfirmasi drop | DO: penuh / sebagian (alasan) / ditolak (alasan) + qty per baris + bukti (foto, tanda tangan, nama penerima, GPS lat/lng/akurasi bila diizinkan) → konfirmasi M5 (faktur otomatis dari qty diterima; sisa ke RTW STAGING saat trip RETURNED). Transfer: "diserahkan" + bukti (penerimaan stok tetap Kepala Toko). Jemput retur/PO: qty dijemput + foto (stok bertambah saat gudang menerima). Dicatat `confirmed_via` DRIVER / DISPATCHER |
| D6 | COD & tagihan | Pelanggan `cod`: DO hanya bisa diterima bersama pembayaran sebesar faktur (tunai/giro); tanpa bayar → "ditolak — tidak bayar". SO pelanggan COD tidak dicek limit kredit. Sopir boleh mencatat tagihan faktur jatuh tempo pelanggan pada drop itu. Tunai → Kas Sopir, giro → Giro Diterima (alur pelunasan M5, kolektor = karyawan) |
| D7 | Biaya perjalanan | Sopir/Dispatcher: jenis (BBM, TOL_PARKIR, LAINNYA), nominal, foto struk, catatan, selama DEPARTED/RETURNED. Item ≥ `distribution.expense_approval_min` (default Rp 500.000) → approval Manajer Operasional; ditolak → tanggungan sopir |
| D8 | Mode offline `/driver` | Konfirmasi drop, tagihan, biaya disimpan di IndexedDB dengan `client_op_id` (UUID) → dikirim ulang otomatis; server idempoten per `client_op_id`; konflik (drop sudah dikonfirmasi) → ditolak + masuk daftar **Perlu dicek** Dispatcher. Berangkat & Tutup trip wajib online |
| D9 | Pulang & Tutup trip | RETURNED: km akhir; drop tanpa hasil → FAILED "tidak dikunjungi"; RTW barang tidak diterima. Tutup (Staf Keuangan, SETTLED): wajib setor tunai = uang jalan − biaya sah + tagihan tunai; giro dicatat terpisah; setor aktual; selisih kurang → Piutang Karyawan, lebih → Pendapatan Lain-lain; semua biaya ≥ batas harus sudah diputuskan |
| D10 | Halaman sopir `/driver` | HP, tombol besar: trip saya hari ini → Berangkat → drop berurutan (alamat, telepon, total, COD) → konfirmasi → biaya → status antrean offline ("3 aksi menunggu sinyal") |
| D11 | Laporan & dashboard | Ketepatan kirim (drop penuh/sebagian/gagal per pelanggan/sopir/periode), utilisasi armada (muatan/kapasitas, trip, km), biaya per trip/armada; strip Distribusi di dashboard Dispatcher & Kepala Gudang |
| D12 | Data dummy | Seed: 4 armada, 6 sopir + 3 kenek, akun `dispatcher`, `sopir.1`, `sopir.2` (sandi demo `.env`), beberapa pelanggan COD. `uv run seed-distribution`: ± 2 minggu trip dari DO `seed-sales` (sebagian/ditolak, transfer, jemput retur, biaya, setoran dengan selisih) |

## Aturan bisnis
| ID | Aturan |
|---|---|
| DST-R01 | Pick list hanya dari DO DRAFT satu gudang yang belum ada di pick list aktif |
| DST-R02 | Ganti batch/rak: produk & gudang sama, ED ≥ tanggal kirim, qty tersedia (fisik − dipesan) cukup; alasan wajib |
| DST-R03 | DO masuk trip hanya bila "siap muat" (pick list PICKED); DO dalam trip hanya berangkat lewat trip. DO tanpa trip boleh berangkat langsung (M5), tetap harus sudah di-pick |
| DST-R04 | Stok keluar saat trip DEPARTED, dari STAGING |
| DST-R05 | Muatan (dus/kg) > kapasitas → peringatan, tidak memblokir |
| DST-R06 | Sebagian/ditolak wajib alasan; sisa barang RTW ke STAGING saat RETURNED |
| DST-R07 | Pelanggan COD: diterima ⇔ pembayaran = total faktur drop itu |
| DST-R08 | Sopir hanya melihat & menjalankan trip dengan `driver_id` = karyawan miliknya (cek server) |
| DST-R09 | Setiap aksi offline idempoten per `client_op_id` (terikat trip & pengguna); pengulangan → hasil yang sama; konflik → "perlu dicek" |
| DST-R10 | Biaya ≥ batas perlu approval sebelum Tutup trip; ditolak → masuk wajib setor |
| DST-R11 | Wajib setor = uang jalan − biaya sah + tagihan tunai; selisih wajib alasan |
| DST-R12 | Saldo Kas Sopir = jumlah trip DEPARTED/RETURNED yang belum SETTLED (checklist akuntansi) |

## Jurnal (EventPoster M4, idempoten, per cabang)
| Kejadian | Jurnal |
|---|---|
| Uang jalan (berangkat) | Dr Kas Sopir (1-1170.nn) / Cr Kas Kantor (rekening pilihan kasir saat trip dibuat) |
| Berangkat (DO) | seperti M5: Dr HPP / Cr Persediaan |
| Tagihan tunai / giro | Dr Kas Sopir / Giro Diterima · Cr Piutang |
| Biaya sah (Tutup trip) | Dr Beban Pengiriman (6-21xx BBM / Tol & Parkir / Lain-lain) / Cr Kas Sopir |
| Setoran | Dr Kas Kantor / Cr Kas Sopir; kurang: Dr Piutang Karyawan; lebih: Cr Pendapatan Lain-lain |

## Izin & peran
| Izin | Peran |
|---|---|
| `core.vehicle.manage`, `core.employee.manage` | Dispatcher, Manajer Operasional, Admin IT |
| `distribution.picklist.view` / `.manage` | Dispatcher, Kepala Gudang (manage); Admin Sales, Manajer Ops (view) |
| `distribution.trip.view` | Dispatcher, Kepala Gudang, Manajer Ops, Staf/Manajer Keuangan, Direktur |
| `distribution.trip.manage` | Dispatcher |
| `distribution.trip.drive` | Sopir (hanya trip sendiri) |
| `distribution.trip.settle` | Staf Keuangan, Manajer Keuangan |
| `distribution.report.view` | Dispatcher, Manajer Ops, Direktur, Kepala Gudang |
| `core.partner.manage` (atribut COD) | Manajer Penjualan (sudah ada) |
| Approval biaya `TRIP_EXPENSE` | Manajer Operasional |

## Keamanan
Akses trip sopir dicek server per aksi; GPS sekali saat konfirmasi dengan izin browser (ditolak → "tanpa lokasi"); foto & tanda tangan dikompres di browser, batas ukuran (foto ≤ 400 KB, tanda tangan ≤ 100 KB), cek magic bytes, disajikan hanya ke yang berhak dengan `nosniff`; `client_op_id` unik per (trip, pengguna); audit setiap konfirmasi & penutupan.

## Pengujian
Unit: urutan pick, validasi ganti batch, kapasitas, aturan COD, wajib setor, mesin status trip/stop. Integration: pick → STAGING → berangkat → konfirmasi → faktur; ganti & kurang; transfer dalam trip; jemput retur/PO; offline idempoten & konflik; COD; biaya + approval; Tutup trip + jurnal; isolasi sopir; checklist Kas Sopir; regresi M5 DO tanpa trip. E2E: Dispatcher pick list → trip; sopir HP konfirmasi (satu via antrean offline); kasir menutup trip. Pytest `seed-distribution`.

## Di luar scope (parking lot)
Optimasi rute otomatis, pelacakan GPS terus-menerus, tolakan giro, pelanggan ditahan, komisi sopir, BBM per km/rasio, tanda tangan sertifikat digital.
