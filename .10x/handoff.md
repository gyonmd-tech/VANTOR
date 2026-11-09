# Handoff → SDE (M1a)
Spec: `.10x/specs/2026-11-09-m1a-admin-foundation-design.md`. ADR-009, ADR-010.
Urutan task: `.10x/decisions/engineering-manager/m1a-admin-foundation.md`. Pendekatan: `decisions/senior-engineer/m1a-admin-foundation.md`.
Pola wajib dari M0 tetap berlaku (lihat bagian akhir handoff M0 di git history / decisions/sde/vantor-erp-foundation.md).

## Progres 2026-11-09 (sesi terhenti karena batas pemakaian)
- SELESAI (API M1a): migrasi `m1a_admin`, kontrak Zod, modul organization/users/settings/numbering/approvals/system, seed (peran, gudang/rak, format nomor, aturan approval, user demo via SEED_DEMO_PASSWORD), change-password, purge sesi. Unit 39 + integration 27 lulus.
- CATATAN: kode error `*_FORBIDDEN` → HTTP 403 (bukan 422).
- BELUM: Web (EM task 9–13): shell `/admin`, organisasi, pengguna, peran, pengaturan, penomoran, aturan approval, inbox `/approvals` mobile + badge, akun saya, analitik sistem; E2E M1a; state SDE/QA/security M1a; merge & tag v0.1.0.
