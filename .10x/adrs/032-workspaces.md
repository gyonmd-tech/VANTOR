# ADR-032: Ruang kerja — pengelompokan menu per pekerjaan, dipilih setelah masuk

**Status:** Accepted (2026-11-14) · **Feature:** m8-data-platform · **Author:** 10x-Team (Architect + Product + Security)

## Context
Pengguna multi-peran (Direktur, Manajer Ops, Kepala Toko, admin) melihat sidebar panjang dan beranda yang mencampur semua modul. Pemilik ingin memilih modul untuk bekerja setelah masuk (Q6 A), tanpa menambah langkah bagi kasir/sopir.

## Decision
1. **Definisi ruang kerja di `contracts`**: id, nama, warna (bold), ikon, menu, dan izin pembukanya — satu sumber untuk API & web.
2. **`GET /me/workspaces`** menghitung ruang kerja dari izin aktor + angka "perlu perhatian" (dari facade modul; endpoint ringkasan yang sama dipakai strip & beranda).
3. **Preferensi di server** (`core.user_preferences`: `last_workspace`, `open_last_on_login`) agar ikut ke perangkat lain.
4. **Alur masuk**: `next=` → tujuan; 1 ruang kerja → langsung; ≥ 2 + buka terakhir & masih diizinkan → terakhir; selain itu `/start`. Ruang kerja aktif dibawa di URL/state web; sidebar hanya menunya; pindah lewat kepala sidebar.
5. **Ruang kerja bukan batas keamanan** (DP-R05): API tetap memeriksa izin per endpoint.

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Selalu tampilkan halaman pilih | Konsisten | Klik ekstra kasir/sopir | Q6 — hanya ≥ 2 ruang kerja |
| Simpan pilihan di browser saja | Tanpa API | Tidak ikut ke HP/PC lain | Preferensi server |
| Ruang kerja sebagai peran/izin baru | Bisa membatasi | Duplikasi RBAC | Tampilan saja |

## Consequences
**Positif:** sidebar dan beranda fokus; halaman pilih sekaligus ringkasan "perlu perhatian".
**Negatif:** semua halaman harus tahu ruang kerja asalnya (menu dipetakan sekali di contracts).
**Risiko:** halaman milik dua ruang kerja (mis. Perlu dipesan di Gudang & Purchasing) → ruang kerja aktif dipertahankan saat membuka halaman bersama.

## Dependencies
ADR-009 (area Administrasi & pengaturan), RBAC izin tiga bagian (`docs/foundation/08-keamanan-dan-akses.md`). Membatasi: menu baru wajib didaftarkan ke ruang kerja di contracts.
