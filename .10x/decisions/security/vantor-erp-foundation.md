# Security — M0 (2026-11-09)

| Kontrol | Status | Bukti |
|---|---|---|
| Hash password Argon2id | ✅ | `@node-rs/argon2`, hash dummy untuk user tak dikenal (anti enumerasi) |
| Session server-side, token di-hash SHA-256 | ✅ | `core.sessions.id` |
| Cookie HttpOnly + SameSite=Lax (+Secure di prod) | ✅ | test integrasi memeriksa HttpOnly |
| CSRF double-submit untuk mutasi | ✅ | test: POST tanpa header → 403 |
| Otorisasi per permission di API | ✅ | test: kasir POST produk → 403 |
| Scope `company_id` di semua query produk | ✅ | repository |
| Rate limit login 5x/15 mnt | ⚠️ in-memory (TD-1) | unit test |
| Validasi input Zod + whitelist sort | ✅ | test validasi 400 |
| Open redirect di `?next=` | ✅ | hanya path relatif `/…` |
| Audit login, gagal login, create/update | ✅ | `core.audit_log` |
| Log meredaksi cookie & CSRF | ✅ | pino `redact` |
| Rahasia di `.env` (di-ignore Git) | ✅ | `.env.example` tanpa nilai |

**Temuan lingkungan (bukan kode):** setelah reset password `postgres`, `pg_hba.conf` **dan** cadangannya berisi `trust` untuk localhost — siapa pun di komputer ini bisa login ke Postgres tanpa password. Perbaikan menunggu pemilik (butuh Administrator). Lihat review.

**Update 2026-11-09:** `pg_hba.conf` sudah kembali ke `scram-sha-256`; login dengan password salah ditolak, `app_rw` tetap bisa login.
