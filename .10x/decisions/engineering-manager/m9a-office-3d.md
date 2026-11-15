# Engineering Manager — M9a Kantor 3D (2026-11-15)

Spec `specs/2026-11-15-m9a-office-3d-design.md` · ADR-033, 034 · branch `feat/m9a-office` dari `main` **sesudah M8 v0.9.0 dirilis** · rilis v0.10.0 (± 3–4 minggu). M9b (tanya-jawab AI, v0.10.1, ± 2 minggu) dibrainstorm terpisah.

## Tugas (berurutan)
1. **Contracts**: `office.ts` (tata letak, zona, 10 peran + modul tujuan/izin), `OfficeEvent`, `narrate()` + prioritas + pembatas laju, izin `office.view`; unit
2. **API Live**: izin + grant seed, index `outbox_events(company_id, id)`, modul `office` dengan `EventStreamHub` + `GET /events/stream` (SSE), pemetaan outbox → `OfficeEvent`, filter cabang, `Last-Event-ID`, heartbeat, batas koneksi; unit pemetaan + integration
3. **Replay**: mart dbt `mart_office_timeline` + uji rekonsiliasi, `GET /office/replay?date=&storeId=` (+ daftar tanggal penting); integration
4. **Web dasar**: kartu ruang kerja Kantor 3D, route `/office`, dynamic import R3F, scene dari tata letak (lantai/dinding/perabot, instancing), kamera isometrik, HD/Halus/Retro; catat ukuran bundel halaman lain
5. **Karakter & pemutar**: model peran dari bentuk dasar, mesin keadaan, truk/rak/antrean/kertas/lampu, rutinitas terjadwal, `OfficePlayer` (jam scene, kecepatan); unit pemutar
6. **HUD & kontrol**: sumber daya, misi, Tim + kartu peran + ikuti kamera, narator, minimap, bar Live/Replay (tanggal, toko, kecepatan, geser jam, lompat kejadian, indikator koneksi), tampilan HP, mode ringkas, aksesibilitas
7. **E2E & kualitas**: Playwright (kartu → `/office`, HUD terisi, Replay jalan, peran → modul, tanpa izin tidak ada kartu), fps HD/Halus di laptop menengah, cek kurangi gerakan
8. **Docs & rilis**: keputusan sde/dba/security/qa, review, README, CHANGELOG `[0.10.0]`, ROADMAP, status/handoff; tanya pemilik sebelum merge/tag/push

## Risiko
- Performa 3D di laptop lemah — diukur sejak tugas 4 (bukan di akhir); mode Halus sebagai cadangan default.
- Bocor data lintas cabang lewat SSE — test integration filter cabang wajib sebelum HUD memakai Live.
- Ketergantungan rilis M8 (run penuh 12 bulan) — spec/ADR boleh lebih dulu; kode M9a dimulai sesudah merge M8.
