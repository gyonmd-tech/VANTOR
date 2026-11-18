# ADR-040: Data sensitif HRD — tabel terpisah terenkripsi, peran HR dari kode peran, setiap pembukaan tercatat

**Status:** Accepted
**Date:** 2026-11-18
**Feature:** m10-hrd (B2)
**Author:** 10x-Team (Architect + Security Engineer)

## Context
HR-R01: NIK/KTP, NPWP, rekening, alamat (dan nanti kesehatan, kolom tambahan bertanda sensitif) utuh hanya untuk Manajer HRD dan pemiliknya; Staf HRD dan Admin hanya dengan alasan; peran lain tersamar; setiap pembukaan utuh tercatat. Fase A (ADR-039) sudah memakai matriks akses `sensitiveAccess(role, kind)` di contracts dan penyamaran di sisi data contoh. Fase B harus menegakkannya di server, dan data ini tidak boleh terbaca begitu saja dari salinan database atau log.

## Decision
1. **Schema `hr`** baru. Data sensitif ada di tabel sendiri `hr.employee_sensitive` (satu baris per karyawan), terpisah dari `hr.employees`, sehingga query daftar/organisasi tidak pernah menyentuhnya.
2. **Enkripsi kolom** dengan `secret-box` yang sama seperti kunci Asisten AI (ADR-035), kunci dari `HR_DATA_KEY` (di luar produksi ada kunci khusus pengembangan; di produksi tanpa kunci → menulis/membuka data sensitif ditolak `HR_KEY_MISSING`). NIK juga disimpan sebagai **HMAC-SHA256** (`nik_hash`) agar "NIK ini sudah dipakai?" bisa dicek tanpa membuka.
3. **Peran HR** ditentukan dari kode peran pengguna (`hrRoleFromCodes`): MANAJER_HRD > STAF_HRD > (FINANCE_*/ACCOUNTANT → KEUANGAN) > ADMIN > ATASAN > KARYAWAN. Matriks akses tetap satu (`sensitiveAccess` di contracts) untuk web dan server.
4. Respons biasa **selalu tersamar**. Nilai utuh hanya lewat `POST /hr/employees/:id/reveal` (satu kolom, alasan wajib bila matriks berkata `REASON`), dan **setiap** pembukaan — termasuk oleh Manajer HRD — ditulis ke `hr.sensitive_access_log` di transaksi yang sama. Pemilik data melihat datanya sendiri (B8, Data saya) juga tercatat.
5. **Peran bawaan** Manajer HRD, Staf HRD, Atasan, Karyawan dibuat saat API menyala bila belum ada (seperti sinkronisasi izin); peran yang sudah ada tidak pernah diubah otomatis.
6. Log akses dibaca lewat `GET /hr/access-log` (`hr.access_log.view`), dengan tanda "perlu dicek" sederhana: di luar jam kerja (21.00–06.00) atau lebih dari 20 pembukaan oleh orang yang sama dalam sehari.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Enkripsi seluruh database / disk saja | Tanpa perubahan kode | Tidak melindungi dari dump, query admin, log | HR-R01 meminta pembukaan per orang tercatat |
| Kolom sensitif di `hr.employees` | Satu tabel | Mudah ikut terambil di daftar/ekspor | Pemisahan membuat kebocoran tak sengaja sulit |
| Peran HR sebagai tabel sendiri | Fleksibel | Dua sumber kebenaran dengan peran & izin core | Izin tetap di core; matriks cukup dari kode peran |

## Consequences
### Positive
- Satu matriks akses untuk web & server; dump database tidak memuat NIK/rekening terbaca.
- Audit yang bisa ditindaklanjuti (Log akses › Perlu dicek).
### Negative
- Pencarian teks atas NIK/alamat tidak mungkin (hanya cocok persis lewat hash).
- Mengganti `HR_DATA_KEY` butuh enkripsi ulang (alat CLI menyusul bila diperlukan).
### Risks
- Kunci hilang = data sensitif tak terbaca: kunci wajib dicadangkan bersama rahasia lain (runbook).

## Dependencies
- ADR-035 (secret-box), ADR-037 (izin efektif × modul), ADR-039 (frontend dulu, matriks akses).
