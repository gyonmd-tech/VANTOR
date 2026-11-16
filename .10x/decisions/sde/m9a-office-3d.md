# SDE — M9a Kantor 3D (2026-11-16)

## Dibangun
- **Contracts** `office.ts`: 15 ruangan, dinding, rak A/B/C, jangkar, `roomAt`; 10 peran (seragam, tugas, halaman + izin, posisi); `OfficeEvent` (13 jenis, tanpa data pribadi); `narrate()` + `NarratorQueue`; hari penting `officeDayTag`. `office-player.ts`: reducer murni event → state scene (`reduceOffice`, `sceneAt`, rutinitas).
- **API** modul `office`: `GET /events/stream` (SSE, `EventStreamHub` satu poller/instance, kursor uuidv7 + jendela 90 dtk untuk commit terlambat, filter cabang, `Last-Event-ID`, heartbeat, maks 3 aliran/pengguna); `GET /office/replay` + `/office/replay/days` (mart dbt, KPI per jam dihitung dari event); izin `office.scene.view`.
- **dbt** `mart_office_timeline` + makro `office_at`/`day_at`; rekonsiliasi struk per jam = semua struk.
- **Web** `/office`: three 0.187 + R3F 9 (dynamic import, hanya halaman ini, ± 250 kB gzip); scene dari tata letak (perabot digabung per warna, rak instanced, LED), 10 peran + pengunjung/staf dari bentuk dasar, truk/antrean/kertas PO/lampu/layar KPI mengikuti state, rutinitas (rapat, Dzuhur, salesman); pemutar Replay (×60–×3600, geser jam, lompat kejadian) & Live (EventSource); HUD game (Pixelify Sans, CSS `vo-`), papan nama & gelembung diproyeksikan per frame ke DOM, Tim → kamera ikut + kartu peran, narator, minimap, tampilan HP.

## Penyimpangan dari spec / rencana
- **Tanpa drei & Zustand**: OrbitControls dari `three/examples`; state pemutar = reducer murni di contracts + ref (bukan store) — lebih sedikit dependensi, logika teruji di contracts.
- Jenis event tambahan **`STORE_SALE`** (Live: satu struk) dan **`INVOICE_POSTED`** (faktur grosir) — ada sumbernya di outbox; **`DEPOSIT_RECEIVED`** belum terisi (tidak ada event setoran; "setoran" ditandai lewat `SESSION_CLOSED`).
- KPI per jam Replay dihitung API dari event (bukan kolom mart).
- Dokumen simulator hanya bertanggal (selalu 10:00:00 WIB) → jam disebar deterministik per jenis di mart; data nyata memakai jam aslinya.
- CSS module tidak bisa dipakai (semua `*.css` lewat loader Tailwind) → CSS biasa berawalan `vo-`.
- `react-hooks/immutability` dimatikan per file di 3 file scene (objek three.js digerakkan di `useFrame`).

## Bug yang ditemukan saat verifikasi
- R3F mereset frustum kamera ortografis ke satuan piksel saat pixel ratio berubah (HD↔Retro) → kantor mengecil jadi titik & klik meleset. Diperbaiki: `camera.manual = true` + hitung ulang pada perubahan dpr.
- LED "mati" dipindah ke y −5 tampak di bawah lantai → diskalakan 0 di tempat.
- Baris outbox palsu dari tes M9a ikut di-replay tes akuntansi M4/M5 → dihapus di `afterAll`.
- Kunjungan `/office` menyimpan ruang kerja terakhir "Kantor 3D" → pola URL setelah masuk di E2E lama ditambah `office`.

## Utang teknis
- TD-50: event setoran toko (`DEPOSIT_RECEIVED`) dari Keuangan.
- TD-51: Live belum punya KPI awal (omzet/struk mulai 0 saat tersambung) — kirim `KPI_SNAPSHOT` dari ringkasan modul saat tersambung.
- TD-52: E2E headless memakai renderer software; fps diukur manual (GPU nyata).
- TD-53: tata letak satu perusahaan & satu toko per scene.
