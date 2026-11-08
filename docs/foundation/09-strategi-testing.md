# 09 — Strategi Testing

**Status:** Review · **Versi:** 1.0 · **Tanggal:** 2026-11-08 · **Pemilik:** QA Engineer

> Di ERP, bug paling mahal adalah **angka yang salah tanpa ada yang sadar** (stok, HPP, jurnal). Karena itu testing difokuskan pada **aturan domain dan invarian**, bukan sekadar mengejar persentase coverage.

---

## 1. Piramida test

| Lapisan | Alat | Fokus | Target |
|---|---|---|---|
| **Unit (domain)** | Vitest | Moving average, konversi satuan, harga bertingkat, limit kredit, transisi status, posting rule | Coverage domain ≥ 90% |
| **Integration (use case + DB)** | Vitest + PostgreSQL nyata (Docker, DB test per worker) | Posting dokumen end-to-end di API: stok, outbox, jurnal, audit | Setiap use case posting punya minimal 1 happy path + 2 error path |
| **Kontrak API** | Supertest + schema Zod | Bentuk respons sesuai `packages/contracts` | Semua endpoint publik |
| **E2E (UI)** | Playwright | Alur kritis lewat browser | 6 alur emas (lihat §3) |
| **Simulasi & invarian** | Python simulator + query invarian | Jalankan simulasi 1–3 bulan lalu cek semua invarian | Setiap akhir milestone |
| **Data (dbt)** | dbt tests | Not null, unique, relasi, nilai mart = total OLTP | Setiap model mart |

## 2. Invarian sistem (wajib lulus kapan pun)

Disimpan sebagai query SQL di `apps/api/test/invariants/` dan dijalankan otomatis setelah integration test serta setelah simulasi.

| # | Invarian |
|---|---|
| I1 | Setiap jurnal seimbang: Σ debit = Σ kredit |
| I2 | Σ `stock_movements` = `stock_balances.qty_on_hand` per (produk, lokasi, batch) |
| I3 | `qty_on_hand` ≥ 0 dan `qty_reserved` ≤ `qty_on_hand` |
| I4 | Nilai stock ledger = saldo akun Persediaan (1-1400) |
| I5 | Total `ar_items` terbuka = saldo akun Piutang Usaha. Total `ap_items` terbuka = saldo Utang Usaha |
| I6 | Setiap dokumen POSTED yang berdampak akuntansi punya tepat satu jurnal (atau jurnal + pembaliknya jika batal) |
| I7 | Tidak ada jurnal di periode `CLOSED` yang dibuat setelah tanggal tutup |
| I8 | `po_lines.qty_received` = Σ GR line POSTED untuk baris tersebut |
| I9 | Neraca seimbang: Aset = Liabilitas + Ekuitas (termasuk laba berjalan) |

## 3. Enam alur emas (E2E)

1. **Beli:** PO → approve → GR parsial → GR sisa → supplier invoice → bayar. Cek stok, HPP, jurnal, dan saldo utang.
2. **Jual grosir:** SO melebihi limit → approve → pick → DO → terkirim sebagian → faktur → pelunasan parsial.
3. **Kasir:** buka shift → 3 transaksi (termasuk diskon dengan PIN atasan dan bayar campuran) → retur → tutup shift dengan selisih.
4. **Transfer:** toko minta → DC setuju → kirim → toko terima dengan selisih.
5. **Opname:** hitung → selisih → hitung ulang → approve → penyesuaian dan jurnal.
6. **Tutup periode:** coba tutup saat ada shift terbuka (ditolak) → selesaikan → tutup → transaksi tanggal lama ditolak.

## 4. Kasus tepi yang harus selalu dipikirkan

| Area | Kasus |
|---|---|
| Konkurensi | Dua kasir menjual stok terakhir bersamaan. Dua orang approve PO yang sama |
| Satuan | Jual 1 PAK dari stok yang tercatat dalam PCS. Konversi menghasilkan pecahan |
| Pembulatan | Diskon % per baris lalu PPN, sehingga total faktur selisih Rp 1 |
| Kedaluwarsa | Batch FEFO sudah lewat ED dan tidak boleh dialokasikan |
| Parsial | GR melebihi PO. Pelunasan melebihi faktur (jadi uang muka/kredit) |
| Batal | Membatalkan GR yang stoknya sudah terjual (harus ditolak atau butuh penanganan khusus) |
| Periode | Dokumen bertanggal mundur ke periode yang sudah ditutup |
| Idempotensi | Tombol "Bayar" di POS ditekan dua kali / jaringan putus lalu retry |
| Otorisasi | Kasir cabang A mengakses struk cabang B lewat URL |

## 5. Data test

- **Fixture builder** di TS (`aProduct().withUom('DUS', 48).build()`) untuk unit/integration test.
- **Skenario seed kecil** (5 produk, 2 gudang, 3 pelanggan) untuk E2E, dibuat ulang setiap run.
- **Simulator besar** (12 bulan) hanya untuk demo dan uji invarian/performa, bukan untuk test harian.

## 6. Gerbang kualitas

| Kapan | Wajib lulus |
|---|---|
| Setiap commit ke `main` (CI) | Lint, typecheck, unit, integration, invarian I1–I8 |
| Akhir milestone | + E2E alur emas yang relevan, simulasi 3 bulan + semua invarian, dan laporan QA di `.10x/reviews/` |
| Sebelum dipakai perusahaan nyata | + uji beban (kasir 3 toko × 2 terminal bersamaan), uji restore backup, dan review keamanan |
