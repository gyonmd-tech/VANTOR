# Risk Register

**Dokumen hidup.** Dicek setiap review mingguan. **Terakhir diupdate:** 2026-11-09

Skala: Kemungkinan (K) dan Dampak (D) bernilai 1–3. Skor = K × D. Skor ≥ 6 ditinjau setiap minggu.

| ID | Risiko | K | D | Skor | Mitigasi | Status |
|---|---|---|---|---|---|---|
| R1 | **Project terhenti di tengah** (motivasi turun, waktu habis, scope membengkak) | 3 | 3 | 9 | Milestone kecil yang bisa didemokan, titik aman di ROADMAP, aturan parking lot, ritual tutup sesi, jurnal kerja | Aktif |
| R2 | Scope creep: modul baru masuk sebelum inti selesai | 3 | 3 | 9 | Non-goals di Visi, Definition of Ready, ide baru masuk parking lot | Aktif |
| R3 | Logika akuntansi/stok salah dan tidak terdeteksi | 2 | 3 | 6 | Invarian I1–I9 di CI, simulasi + cek invarian di setiap milestone | Aktif |
| R4 | Kurva belajar NestJS/Prisma memperlambat M0–M1 | 2 | 2 | 4 | M0 sengaja kecil, satu modul acuan (`products`) ditiru modul lain | Aktif |
| R5 | Kebutuhan studi kasus berbeda dengan perusahaan nyata nanti | 2 | 2 | 4 | Perpustakaan kasus (`docs/cases/`), konfigurasi (aturan approval, price list, penomoran) bukan hardcode | Aktif |
| R6 | Performa memburuk dengan data simulasi besar (1,5 jt stock movement) | 2 | 2 | 4 | Indeks sejak awal, profil `small` untuk dev, uji performa di M8 | Aktif |
| R7 | Docker tidak bisa dipasang di mesin (virtualisasi/WSL) | 1 | 2 | 2 | Alternatif PostgreSQL native Windows | Terjadi → dimitigasi (Postgres 16 native) |
| R8 | Office 3D menyita waktu sebelum ERP inti selesai | 2 | 2 | 4 | Dijadwalkan M9. Prototipe visual boleh dikerjakan sebagai "hobi" tanpa menyentuh backend | Aktif |
| R10 | Versi terbaru (Next 16, Nest 12, Prisma 7) berbeda dari pengetahuan umum/tutorial; perilaku baru (Activity, Cache Components, ESM-only) memicu bug halus | 3 | 2 | 6 | Baca docs bawaan di `node_modules/next/dist/docs`, E2E untuk alur utama, catat pola di decisions/sde | Aktif |
| R11 | PostgreSQL lokal dalam mode `trust` setelah reset password | 3 | 2 | 6 | Kembalikan `pg_hba.conf` ke `scram-sha-256` (Administrator) | Selesai 2026-11-09 (terverifikasi: password salah ditolak) |
| R9 | Regulasi pajak (PPN/e-Faktur) berubah | 2 | 1 | 2 | Tarif pajak dikonfigurasi, integrasi e-Faktur di luar scope v1 | Aktif |

## Riwayat

| Tanggal | ID | Kejadian |
|---|---|---|
| 2026-11-08 | – | Register dibuat |
| 2026-11-09 | R7 | Docker tidak ada; dipakai PostgreSQL 16 native |
| 2026-11-09 | R10, R11 | Ditambahkan setelah verifikasi M0 |
| 2026-11-09 | R11 | Ditutup: pg_hba.conf kembali scram-sha-256 |
