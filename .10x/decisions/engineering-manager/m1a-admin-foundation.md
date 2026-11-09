# EM — M1a (2026-11-09)
Urutan (tiap task ≤ setengah hari kerja manusia):
1. Skema & migrasi `m1a_admin` (gudang, lokasi, settings, numbering, approval) + seed peran & aturan contoh
2. Kontrak Zod M1a
3. API organisasi
4. API user, peran, akun saya (+ pencabutan sesi)
5. API pengaturan
6. API penomoran (domain format + facade + admin)
7. API approval (domain langkah + facade + keputusan + inbox + uji aturan)
8. API analitik sistem (ringkasan, event + ulangi, audit, sesi) + cleanup sesi terjadwal
9. Web: shell `/admin` + ringkasan
10. Web: organisasi, pengguna, peran
11. Web: pengaturan, penomoran, aturan approval
12. Web: inbox `/approvals` (mobile) + badge + akun saya
13. Web: analitik sistem (event, audit, sesi)
14. Test integrasi & E2E, verifikasi mobile, state, push
Risiko: scope UI besar → komponen bersama dibuat sekali di langkah 9.
