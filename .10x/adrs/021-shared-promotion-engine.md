# ADR-021: Mesin promo bersama (grosir M5, kasir M7)

**Status:** Accepted (2026-11-11) · **Feature:** m5-sales · **Author:** 10x-Team (Architect + Staff Engineer)

## Context
Pemilik memilih (Q5 C) promo grosir di M5. Kasir (M7) juga butuh promo. Bila promo dibangun di modul `sales`, POS harus bergantung pada sales.

## Decision
1. Promo tinggal di modul **`core/pricing`** (tabel `core.promotions`), bersama daftar harga. Fungsi murni `applyPromotions(lines, promos, ctx)` + `PricingFacade.promotions(db, {companyId, priceListId, date})`.
2. Dua jenis v1: **BONUS** (beli `buyQty` satuan `buyUom` produk X → gratis `freeQty` satuan `freeUom` produk Y, berlipat) dan **DISCOUNT** (% untuk produk atau kategori, qty minimum). Periode berlaku, daftar harga sasaran (kosong = semua), aktif/nonaktif.
3. **Satu promo terbaik per baris** (nilai terbesar), tidak bertumpuk dengan promo lain; diskon promo dicatat terpisah dari diskon manual (diskon manual dihitung setelah promo dan hanya diskon manual yang dibatasi peran).
4. Baris bonus = baris SO sendiri berharga 0 dengan `promotionId`; stok & HPP tetap jalan (biaya promosi tercermin di HPP).

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Promo di modul sales | Dekat dengan SO | POS bergantung pada sales | Boundary |
| Aturan promo bebas (ekspresi) | Fleksibel | Sulit diuji & dijelaskan | YAGNI |
| Promo bertumpuk | Lebih kaya | Hasil sulit diprediksi | Satu terbaik per baris |

## Consequences
- (+) M7 tinggal memanggil facade yang sama.
- (−) Bundling lintas produk (beli A+B diskon) belum ada → parking lot.
