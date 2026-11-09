# ADR-008: Nama produk menjadi Vantor

**Status:** Accepted (2026-11-09)
**Date:** 2026-11-09
**Feature:** vantor-erp-foundation
**Author:** 10x-Team (CTO + Staff Engineer)

## Context
Codename awal produk adalah "Sinergi". Pemilik project membuat repository GitHub `gyonmd-tech/VANTOR` dan menetapkan **Vantor** sebagai nama project. Nama perlu seragam di kode, paket, UI, database, dan dokumen agar tidak membingungkan saat project dibawa ke perusahaan.

## Decision
- Nama produk: **Vantor ERP**. Studi kasus tetap PT Sumber Makmur Distribusi.
- Paket workspace: `@vantor/*`; paket Python: `vantor_data`; database: `vantor` dan `vantor_test`; slug fitur state: `vantor-erp-foundation`.
- ADR-001 s/d ADR-007, entri jurnal kerja, dan riwayat CHANGELOG **tidak diubah** karena merupakan catatan sejarah. Di dalamnya, "Sinergi" berarti Vantor.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Ganti hanya nama tampilan (UI/README) | Cepat | Kode, paket, dan DB tetap "sinergi" → dua nama selamanya | Membingungkan kontributor baru |
| Ganti semua termasuk ADR lama | Satu nama di semua file | Mengubah catatan keputusan yang sudah diterima | Melanggar aturan ADR immutable |

## Consequences
### Positive
- Satu nama di repo, UI, paket, dan database sejak awal (biaya rename paling murah sekarang, sebelum M1).

### Negative
- Clone lama perlu `pnpm install` ulang dan `.env` lama perlu memakai nama database baru.

### Risks
- Mesin lain dengan database `sinergi` lama: jalankan `ALTER DATABASE sinergi RENAME TO vantor` (pemilik DB) atau setup ulang dengan `infra/db/setup-local.ps1`.

## Dependencies
- Tidak mengubah keputusan arsitektur ADR-001..007.
