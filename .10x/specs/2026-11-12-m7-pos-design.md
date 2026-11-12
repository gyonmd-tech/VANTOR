# Spec: M7 — POS Kasir

**Tanggal:** 2026-11-12 · **Status:** Menunggu review pemilik · **Feature slug:** `m7-pos`
**Rilis:** M7a → v0.8.0 (kasir online), M7b → v0.8.1 (offline penuh), M7c → v0.8.2 (perangkat & kontrol) — Q8 B
**Keputusan brainstorm:** Q1 **C** offline penuh (menggantikan ADR-006); Q2 **C** retail + pelanggan grosir (harga & promo grosir) + bon (online, cek kredit); Q3 **C** tunai/QRIS/debit/kartu/e-wallet/transfer/voucher, campuran, akun perantara per penyedia + MDR + pencocokan pencairan; Q4 **C** hari terminal + sesi laci per kasir (serah-terima) + cash drop + kas kecil + setoran + laporan X/Z; Q5 **C** retur dengan & tanpa struk, kondisi barang, tukar, refund voucher; Q6 **C** layar pelanggan, cetak kiosk, ESC/POS WebUSB/WebSerial, laci, kamera, timbangan, EDC (antarmuka + simulator); Q7 **A** Docker Compose lokal (tanpa VPS); Q8 **B** tiga rilis.
**Dasar:** docs/modules/pos.md, foundation/04 §3, ADR-012 (harga), ADR-013/014 (stok), ADR-017/018 (posting & periode), ADR-019/020 (faktur & pelunasan), ADR-021 (promo), ADR-023 (offline idempoten), ADR-025/026/027 (baru). ADR-006 → Superseded oleh ADR-025.

## Scope per rilis
| # | Fitur | Rilis |
|---|---|---|
| P1 | Master: `pos.terminals` (toko, kode, lokasi jual, prefiks nomor, profil perangkat, status aktivasi), `pos.payment_providers` (metode, nama, MDR %, akun perantara, rekening tujuan), PIN Kepala Toko (hash argon2 di profil pengguna), pengaturan `pos` (diskon kasir 5 / kepala toko 10, selisih laci 50.000, cash drop 3.000.000, retur ≥ 100.000 perlu PIN, masa retur 7 hari, masa voucher 90 hari, toleransi bon 10% di atas limit) | a |
| P2 | Hari terminal & sesi laci: buka hari, buka sesi (modal per pecahan), serah-terima (tutup sesi → sesi baru, modal = hitungan sebelumnya), tutup sesi (seharusnya vs fisik, selisih > batas → catatan + verifikasi), tutup hari (semua sesi tertutup) + laporan X/Z | a |
| P3 | Layar `/pos`: scan (scanner USB = keyboard), cari F2, qty F4, satuan, pelanggan grosir F6, diskon F8 (+ PIN), bayar F10, batal baris Esc; harga RETAIL toko / daftar harga pelanggan; promo otomatis (mesin ADR-021); struk HTML 58/80 mm via print browser | a |
| P4 | Pembayaran campuran: tunai (kembalian), QRIS, DEBIT, KREDIT, EWALLET, TRANSFER (penyedia + referensi), VOUCHER (sebagian boleh); bon pelanggan grosir → faktur M5 (cek limit & tunggakan; lewat limit ≤ toleransi dengan PIN) | a |
| P5 | Retur dengan struk (≤ masa retur): baris & qty, kondisi (bagus → lokasi jual, rusak/ED → karantina toko), refund tunai/voucher/metode asal; bon → nota kredit M5; tukar barang (retur + struk baru, selisih); PIN bila ≥ batas | a |
| P6 | Uang: cash drop (PIN, ke Kas Brankas Toko), kas kecil (PIN, jenis, foto bukti), setoran toko ke bank, pencairan EDC/QRIS (pencocokan + MDR), voucher (daftar, sisa, kedaluwarsa) | a |
| P7 | Jurnal ringkas per sesi laci (ADR-026) + checklist M4: Kas Laci = sesi terbuka, Piutang EDC/QRIS = belum cair, Utang Voucher = sisa voucher aktif | a |
| P8 | Laporan & dashboard toko: penjualan per jam/kasir/metode/produk, X/Z, override, retur, selisih laci; strip Kepala Toko | a |
| P9 | Docker Compose: Postgres + migrasi + seed (+ data dummy opsional) + API + web; README | a |
| P10 | Data dummy `uv run seed-pos` (2 minggu, pola jam/akhir pekan, volume diatur) | a |
| P11 | Offline penuh (ADR-025): IndexedDB katalog/harga/promo/voucher/hash PIN/struk 7 hari, rentang nomor cadangan per terminal, hari & sesi offline, sinkron idempoten, konflik → "Perlu dicek" Kepala Toko | b |
| P12 | Perangkat (ADR-027): layar pelanggan (BroadcastChannel), cetak kiosk, ESC/POS WebUSB/WebSerial + laci, kamera (BarcodeDetector), timbangan serial (barang per kg), antarmuka EDC + simulator | c |
| P13 | Retur tanpa struk (online, PIN + alasan, harga terendah 30 hari, batas per transaksi & per hari, hanya tunai/voucher) + laporan kontrol per kasir | c |

## Aturan bisnis
| ID | Aturan |
|---|---|
| POS-R01 | Satu sesi laci terbuka per terminal dan per kasir |
| POS-R02 | Transaksi hanya saat sesi OPEN di hari terminal OPEN, di terminal aktif toko kasir |
| POS-R03 | Diskon manual: kasir ≤ 5%, dengan PIN Kepala Toko ≤ 10%, di atas itu ditolak |
| POS-R04 | Setiap struk, retur, dan pergerakan uang membawa `client_id` (UUID) — idempoten |
| POS-R05 | Selisih laci > Rp 50.000 wajib catatan dan verifikasi Kepala Toko |
| POS-R06 | Jurnal diringkas per sesi laci; detail struk tetap bisa ditelusuri |
| POS-R07 | Struk final tidak bisa diubah; koreksi = retur |
| POS-R08 | Harga = daftar harga pelanggan grosir bila dipilih, selain itu RETAIL toko; satu promo terbaik per baris |
| POS-R09 | Bon hanya pelanggan grosir, online; eksposur > limit → PIN Kepala Toko hingga toleransi, di atas itu ditolak; ada tunggakan > 30 hari → ditolak |
| POS-R10 | Non-tunai wajib penyedia + referensi; kembalian hanya dari tunai; total bayar ≥ total struk kecuali bon |
| POS-R11 | Voucher: aktif, belum kedaluwarsa, sisa ≥ dipakai; dipakai sebagian → sisa tetap |
| POS-R12 | Retur dengan struk: qty ≤ dibeli − diretur, ≤ masa retur; nilai ≥ batas → PIN |
| POS-R13 | Nilai laci seharusnya = modal + tunai masuk − kembalian − refund tunai − cash drop − kas kecil |
| POS-R14 | Cash drop & kas kecil wajib PIN Kepala Toko; kas kecil wajib foto bukti |
| POS-R15 | Pencairan: dana diterima + MDR (tarif × nilai transaksi) = total transaksi; sisa selisih wajib alasan |
| POS-R16 | Stok keluar per struk dari lokasi jual terminal (FEFO); boleh minus → daftar pengecualian |

## Jurnal (ringkas per sesi laci, saat sesi ditutup)
| Kejadian | Jurnal |
|---|---|
| Penjualan tunai | Dr Kas Laci Toko / Cr Penjualan Retail + PPN Keluaran |
| Penjualan non-tunai | Dr Piutang EDC/QRIS (per penyedia) / Cr Penjualan Retail + PPN |
| Voucher dipakai | Dr Utang Voucher / Cr Penjualan Retail (+ PPN) |
| Retur | Dr Retur & Potongan Penjualan (4-1900) + PPN / Cr Kas Laci / Piutang EDC / Utang Voucher (refund voucher) |
| HPP | Dr HPP / Cr Persediaan (jumlah movement POS & PRN sesi itu) |
| Selisih laci | Dr Selisih Kas / Cr Kas Laci (kurang), sebaliknya bila lebih |
| Cash drop | Dr Kas Brankas Toko / Cr Kas Laci Toko |
| Kas kecil | Dr Beban (jenis) / Cr Kas Laci Toko |
| Bon | faktur M5 per transaksi (Dr Piutang Usaha / Cr Penjualan Grosir + PPN); bagian yang dibayar mengikuti baris di atas |
| Setoran toko | Dr Bank / Cr Kas Brankas Toko (selisih → Selisih Kas) |
| Pencairan | Dr Bank + Dr Beban MDR / Cr Piutang EDC/QRIS |

Akun (ADR-026): Kas Laci 1-1150 (dimensi cabang toko), Kas Brankas Toko = rekening Kas Toko yang ada (KAS-BKS/CBT/TMB), Piutang EDC/QRIS 1-1350 (+ sub-ledger penyedia di POS), Utang Voucher 2-1600 (baru), Penjualan Retail 4-1200, Retur 4-1900, Beban MDR 6-1900 (baru), kas kecil ke beban toko 6-1600/6-1300/6-1400/8-1900.

## Izin & peran
| Izin | Peran |
|---|---|
| `pos.sale.create`, `pos.session.manage` | Kasir, Kepala Toko |
| `pos.override.approve` (punya PIN) | Kepala Toko |
| `pos.terminal.manage`, `pos.cash.manage`, `pos.report.view` | Kepala Toko, Manajer Operasional |
| `pos.settlement.manage` | Staf Keuangan, Manajer Keuangan |
| `pos.provider.manage` | Manajer Keuangan, Admin IT |

## Keamanan
PIN 6 digit di-hash argon2, kunci 15 menit setelah 5 salah, tiap pemakaian tercatat (`pos.overrides`). Terminal diaktifkan dengan kode sekali pakai dan bisa dicabut; kasir hanya di terminal tokonya. `client_id` terikat terminal & pengguna. Struk & retur tidak bisa dihapus. Foto bukti kas kecil memakai pola lampiran M6. M7b: hash PIN offline ≤ 7 hari, dihapus saat terminal dicabut.

## Pengujian
Unit: total, pembulatan, kembalian, promo retail, batas diskon/PIN, bayar campuran & voucher, nilai laci seharusnya, MDR, retur & tukar, aturan bon. Integration: struk → stok; tutup sesi → jurnal seimbang & HPP = movement; bon → faktur & cek limit; voucher sekali pakai/sebagian; retur bagus/rusak; cash drop/kas kecil/setoran; pencairan + MDR; idempoten `client_id`; kasir toko lain 403; checklist Kas Laci/EDC/Voucher. E2E (M7a): buka sesi → scan 3 barang (1 promo) → diskon + PIN → bayar tunai + QRIS → struk → retur 1 barang ke voucher → cash drop → tutup sesi dengan selisih → verifikasi → laporan Z. Pytest `seed-pos`. M7b/M7c: tes offline/sinkron/konflik & simulator perangkat.

## Di luar scope (parking lot)
Deploy VPS, staging & observabilitas, integrasi QRIS dinamis/payment gateway, adaptor EDC vendor nyata, member/poin, pajak per struk e-Faktur.
