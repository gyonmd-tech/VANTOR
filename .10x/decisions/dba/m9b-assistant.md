# DBA — M9b Asisten AI (2026-11-16)
- Migrasi `20261116120000_m9b_assistant` (schema `core`): `ai_settings` (satu baris per perusahaan; `api_key_enc` teks base64 iv‖tag‖ciphertext), `ai_conversations`, `ai_messages` (FK ke percakapan, `ON DELETE CASCADE`).
- Index: `ai_messages (company_id, created_at)` untuk pemakaian/kuota perusahaan & log, `(company_id, user_id, created_at)` untuk kuota per orang, `(conversation_id, created_at)` untuk riwayat; `ai_conversations (company_id, user_id, updated_at)`.
- Kuota dihitung dari `ai_messages` hari ini (tengah malam WIB) — tidak ada tabel penghitung terpisah; cukup untuk ribuan pertanyaan/hari.
- Retensi: hapus pesan > 90 hari lalu percakapan kosong (worker 6 jam, hanya saat `OUTBOX_WORKER=on`).
- Database demo `vantor_demo` belum dimigrasi ke M9b (jalankan `node scripts/demo-db.mjs run pnpm --filter @vantor/api exec prisma migrate deploy` bila Asisten AI dipakai di demo).
