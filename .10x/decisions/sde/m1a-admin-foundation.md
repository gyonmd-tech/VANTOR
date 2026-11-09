# SDE — M1a Fondasi Administrasi (2026-11-09)

## Yang dibangun
| Area | API | Web |
|---|---|---|
| Organisasi | `core/organization` (cabang, gudang, lokasi + `OrganizationFacade`) | `/admin/organization` |
| Pengguna & peran | `core/users` (CRUD user, reset password, peran + matriks izin) | `/admin/users`, `/admin/roles` |
| Akun saya | `POST /auth/change-password` | `/account` |
| Pengaturan | `core/settings` (skema Zod per key, versi) | `/admin/settings` |
| Penomoran | `core/numbering` (`NumberingFacade.next` tanpa celah, format admin) | `/admin/numbering` |
| Approval | `core/approvals` (`ApprovalFacade.submit/cancel`, keputusan, inbox, uji aturan, event outbox) | `/admin/approval-rules`, `/approvals` (HP) |
| Analitik sistem | `core/system` (ringkasan, event + ulangi, audit, sesi + cabut, purge sesi per jam) | `/admin`, `/admin/system`, `/admin/audit` |
| Shell | — | menu Approval + badge, Administrasi (berizin), Akun saya, nav HP |

Seed: 9 peran, gudang & rak 4 cabang, 14 format nomor, aturan approval (PO/TEST/ADJ/JV), user demo penyetuju (opsional, `SEED_DEMO_PASSWORD`).

## Deviasi dari rencana
| Rencana | Kenyataan | Alasan |
|---|---|---|
| Kode `*_FORBIDDEN` → 422 di spec/test awal | 403 | Konvensi filter Problem Details yang sudah ada (lebih benar secara HTTP) |
| shadcn/ui di M1a | Komponen sendiri `components/kit.tsx` (Modal `<dialog>`, DataTable, Tabs, StatCard) | Fokus fitur; shadcn tetap TD-3 |

## Bug ditemukan saat verifikasi (diperbaiki + diuji)
1. **Hydration mismatch** di area admin: data user (izin) tersedia saat hydration di klien tapi tidak di server → `useMe()` menahan data sampai setelah hydration (`useHydrated`).
2. **Dua form `key` sama** (versi 0) di Pengaturan → key berprefiks.
3. **Skema Zod tidak idempoten**: klien mengubah `''`→`null`, API menolak `null` (cabang tidak bisa disimpan tanpa alamat) → `optionalText` & deskripsi peran menerima `null`; test round-trip baru untuk semua skema form.
4. **UX inbox**: konfirmasi keputusan hilang bersama kartu → pesan di tingkat halaman.
5. Batang grafik login tidak tampil (tinggi % tanpa tinggi induk pasti).

## Tech debt baru
| ID | Hutang | Kapan |
|---|---|---|
| TD-7 | `window.confirm` untuk hapus/cabut → ganti dialog konfirmasi bersama | Bersama shadcn (TD-3) |
| TD-8 | Daftar aksi/objek audit di UI ditulis manual → ambil dari API | M1b |
| TD-9 | Pengaturan baru perlu form manual per key | Saat key ke-3 ditambah |
