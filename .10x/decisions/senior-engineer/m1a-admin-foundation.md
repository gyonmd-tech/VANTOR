# Senior Engineer — M1a (2026-11-09)
- **Numbering:** `INSERT … ON CONFLICT (company_id, doc_type, branch_id, period_key) DO UPDATE SET last_no = document_sequences.last_no + 1 RETURNING last_no` — `branch_id` NULL tidak cocok di UNIQUE, jadi pakai UUID nol untuk "tanpa cabang". Uji paralel dengan 2 transaksi.
- **Approval:** `buildSteps(rules, amount, branchId)` murni: filter aktif, doc_type, `min_amount ≤ amount`, cabang cocok/null; kelompokkan per level, ambil aturan paling spesifik (cabang > umum) per level. Keputusan: kunci request `FOR UPDATE`, cek langkah aktif, peran & cabang penyetuju, pengaju ≠ penyetuju.
- **Pencabutan sesi:** `deleteMany sessions where userId` di transaksi yang sama dengan perubahan user.
- **Analitik:** raw SQL agregat dengan parameter; `pg_database_size(current_database())`, `pg_stat_user_tables` untuk schema `core`.
- **Bagian rawan:** matriks izin (UI besar) → tampilkan per modul dengan checkbox; ADMIN read-only.
