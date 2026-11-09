# Security — M1a (2026-11-09)
| Kontrol | Status | Bukti |
|---|---|---|
| Setiap endpoint admin digating permission | ✅ | integration: kasir → 403 di 5 endpoint admin |
| Pengaju ≠ penyetuju (CORE-R04) | ✅ | unit + integration + UI tidak menampilkan tombol |
| Penyetuju harus punya peran **dan** akses cabang (CORE-R14) | ✅ | integration cabang lain |
| Lock baris saat keputusan (dua penyetuju bersamaan) | ✅ | `SELECT … FOR UPDATE` |
| Tidak bisa mengunci diri (nonaktif diri / cabut ADMIN sendiri) | ✅ | unit + integration |
| Nonaktif / reset password / ganti password mencabut sesi | ✅ | integration |
| Peran ADMIN read-only, izin tak dikenal ditolak | ✅ | integration |
| Pengaturan tervalidasi skema + versi (anti overwrite) | ✅ | integration |
| Aksi admin (ulangi event, cabut sesi, uji aturan) diaudit | ✅ | integration audit filter |
| Sesi kedaluwarsa dibersihkan tiap jam | ✅ | `SystemService` |
| Data izin tidak bocor ke HTML server (dirender setelah hydration) | ✅ | `useHydrated` |

Catatan: ID sesi yang ditampilkan di Analitik adalah hash SHA-256 token, bukan token — tidak bisa dipakai untuk login. Password user demo hanya dibuat jika `SEED_DEMO_PASSWORD` di-set (jangan di-set di produksi).
