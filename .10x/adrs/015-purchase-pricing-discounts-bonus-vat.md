# ADR-015: Harga beli — diskon bertingkat, bonus barang, dan PPN terhadap harga pokok

**Status:** Proposed (2026-11-10)
**Date:** 2026-11-10
**Feature:** m3-purchasing
**Author:** 10x-Team (Architect + Staff Engineer)

## Context
Pabrik memberi diskon bertingkat per baris dan bonus barang (Q1). Harga pokok rata-rata bergerak (ADR-004) dihitung per satuan dasar saat barang berbiaya masuk. SMD tercatat PKP dengan PPN 11% (pengaturan pajak M1a).

## Decision
1. **Diskon bertingkat** per baris, maks. 3 persen berurutan: `bersih = harga × (1 − d1) × (1 − d2) × (1 − d3)`; jumlah baris = `bersih × qty`, dibulatkan 2 desimal (Rupiah) **per baris**. Disimpan: harga, d1–d3, harga bersih per satuan (4 desimal), jumlah baris.
2. **Bonus** = kolom `bonus_qty` di baris yang sama (produk & satuan sama), bukan baris terpisah. Saat GR, bonus diposting sebagai baris masuk **berbiaya 0** → rata-rata bergerak turun otomatis (Q1). Bonus tidak ditagih.
3. **Harga pokok** baris berbayar = harga bersih per satuan ÷ faktor satuan → per satuan dasar.
4. **PPN**: dihitung di tingkat dokumen dari pengaturan (`vatRate`, `pricesIncludeVat`). PKP → PPN masukan dicatat terpisah, **tidak** masuk harga pokok; non-PKP → harga pokok termasuk PPN. Bila `pricesIncludeVat`, harga dipisah dulu menjadi DPP + PPN.
5. Diskon tingkat dokumen (mis. potongan bayar cepat) **tidak** di M3 — dicatat di M4 sebagai potongan pembayaran.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Bonus sebagai baris terpisah berharga 0 | Mirip faktur pabrik | Sulit mencocokkan sisa PO per produk | Satu baris lebih mudah untuk GR & 3-way match |
| Bonus menurunkan harga per unit (dirata ke baris berbayar) | Rata-rata sama | Harga per unit di PO jadi tidak sama dengan faktur | Pemilik memilih bonus = stok berharga 0 |
| Diskon dijumlah (10% + 2% = 12%) | Sederhana | Bukan praktik pabrik | Diskon bertingkat berurutan adalah standar FMCG |

## Consequences
- Harga pokok rata-rata mencerminkan bonus; laporan margin (M8) akurat.
- PO/tagihan menampilkan diskon persis seperti faktur pabrik.
- Pembulatan per baris dapat berbeda Rp 1–2 dari faktur pabrik → toleransi 3-way match 1% (ADR-016) menyerapnya.

## Dependencies
ADR-004, ADR-009 (pengaturan pajak), ADR-016.
