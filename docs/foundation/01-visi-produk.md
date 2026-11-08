# 01 — Visi Produk

**Status:** Review · **Versi:** 1.0 · **Tanggal:** 2026-11-08 · **Pemilik:** CTO + Product Manager

> Sinergi ERP adalah sistem kerja terpadu untuk perusahaan distributor. Pembelian dari pabrik, gudang, penjualan grosir, kasir toko, pengiriman dan akuntansi berjalan di **satu data yang sama**, sehingga setiap barang dan setiap rupiah bisa dilacak dari awal sampai akhir.

---

## 1. Masalah yang diselesaikan

Distributor skala UKM–menengah di Indonesia biasanya bekerja dengan:

| Kondisi saat ini | Akibatnya |
|---|---|
| Stok dicatat di Excel per gudang, kasir memakai aplikasi POS terpisah | Stok di sistem berbeda dengan stok fisik, dan baru ketahuan saat opname |
| Order grosir masuk lewat WhatsApp, lalu disalin manual ke nota | Order terlewat, salah harga, pengiriman terlambat |
| Surat jalan ditulis tangan, bukti terima hilang | Piutang tidak bisa ditagih karena tidak ada bukti |
| Akuntan menginput ulang semua transaksi di akhir bulan | Laporan keuangan terlambat 2–4 minggu dan rawan salah |
| Harga beli naik tapi harga jual tidak ikut disesuaikan | Margin tergerus diam-diam |
| Tidak ada approval yang jelas | Diskon dan pembelian di luar wewenang |

**Akar masalahnya:** setiap divisi punya "kebenarannya" sendiri, dan tidak ada satu alur yang mengikat dokumen dari pembelian sampai pembayaran.

## 2. Visi

> **"Satu transaksi, dicatat sekali, dipakai semua divisi."**

Setiap kejadian bisnis (barang datang, barang terjual, barang dikirim, uang masuk) dicatat **satu kali** di tempat kejadiannya. Dampaknya ke stok, utang/piutang dan jurnal akuntansi terjadi **otomatis**.

## 3. Tujuan (Goals)

| # | Tujuan | Ukuran keberhasilan (prototype) |
|---|---|---|
| G1 | Alur dokumen tertutup dari beli sampai bayar dan dari jual sampai terima uang | 100% dokumen punya jejak ke dokumen asal dan dokumen turunannya |
| G2 | Stok akurat real-time per lokasi | Stok ledger = saldo stok, dan selisih opname tercatat sebagai penyesuaian |
| G3 | Akuntansi otomatis | 0 jurnal manual untuk transaksi operasional, dan neraca selalu seimbang |
| G4 | Kasir cepat | Satu transaksi 5 item selesai dalam < 30 detik dengan barcode |
| G5 | Kontrol dan audit | Setiap perubahan tercatat siapa, kapan, apa, dan approval sesuai wewenang |
| G6 | Data siap dianalisis | Data mart harian tersedia untuk Python/dashboard |
| G7 | Bisa didemokan dengan meyakinkan | Data dummy 12 bulan (ribuan transaksi) dan tampilan AI Office 3D |

## 4. Bukan tujuan (Non-goals) di versi prototype

Hal-hal ini **sengaja tidak dikerjakan** dulu supaya project selesai. Semuanya tercatat di [parking lot](../living/parking-lot.md).

- HR & Payroll, rekrutmen, absensi
- Manufaktur / produksi
- Aplikasi mobile native (sopir dan sales cukup memakai web responsif)
- Kasir offline (v1 butuh internet, lihat ADR-006)
- Integrasi resmi e-Faktur/Coretax, marketplace, dan payment gateway
- Multi-perusahaan (multi-company) dengan konsolidasi
- Multi-mata uang

## 5. Prinsip produk

1. **Dokumen adalah raja.** Setiap aksi bisnis adalah dokumen bernomor dengan status jelas (Draft → Disetujui → Selesai). Tidak ada perubahan stok atau uang tanpa dokumen.
2. **Tidak ada hapus, yang ada batal.** Dokumen yang sudah diposting tidak bisa diedit atau dihapus, hanya dibatalkan atau dibalik dengan dokumen pembalik.
3. **Otomatis tapi bisa dilacak.** Jurnal otomatis selalu menunjuk ke dokumen sumbernya.
4. **Wewenang eksplisit.** Approval mengikuti aturan (nominal, diskon, limit kredit), bukan kebiasaan.
5. **Cepat untuk pekerjaan berulang.** Kasir dan gudang dirancang keyboard-first dan scan-first.
6. **Modular.** Modul baru (HR, Manufaktur) bisa dipasang ke fondasi tanpa membongkar yang lama.

## 6. Pengguna utama

Detail persona ada di [Studi Kasus](02-studi-kasus-perusahaan.md#5-peran--persona). Ringkasnya: Direktur, Purchasing, Gudang, Admin Sales & Salesman, Kasir & Kepala Toko, Dispatcher & Sopir, Finance & Akuntan, serta Admin IT.

## 7. Arah jangka panjang

```mermaid
timeline
    title Arah Sinergi ERP
    Prototype (M0–M7) : Core + Inventory + Purchasing + Accounting + Sales + Distribusi + POS
    Showcase (M8–M9) : Data platform Python + Dashboard + AI Office 3D
    Siap Pakai : Hardening, deploy, migrasi data, pelatihan user
    Ekspansi : HR & Payroll, Manufaktur, CRM, POS offline, e-Faktur
```

Tujuan akhirnya adalah sebuah fondasi yang bisa kamu **bawa ke perusahaan nyata**: jalankan apa adanya untuk distributor, atau kembangkan modul baru sesuai kebutuhan perusahaan tersebut.
