# QA — M7b POS offline (2026-11-13)
- Unit: `pos-core` 19 (promo, register, `priceLines`/`receiptFigures`); API +3 (`sealPin` dibuka `hash-wasm` + Web Crypto seperti browser; tanda tangan).
- Integration `m7b.int.ts` (10): paket tanpa cookie (harga, PIN tersegel, jatah 1–500, versi stabil), RETRY berurutan, hari/sesi/struk offline + diskon PIN + PRICE_DIFF + replay DUPLICATE, tanda tangan palsu REJECTED, PIN tak terbukti, nomor di luar jatah, cash drop + tutup sesi (jurnal tanggal bisnis) + serah-terima + retur berlebih + PIN diganti, kiriman tak bisa diterima → REJECTED + anak RETRY, Perlu dicek + selesaikan + rekonsiliasi buku tetap, terminal dicabut.
- E2E `m7b-offline.spec.ts`: dev (offline di tempat) dan build produksi `E2E_BASE_URL` (reload tanpa internet dari service worker) — keduanya lulus.
- Pytest +1 (kunci offline Python = format server).
