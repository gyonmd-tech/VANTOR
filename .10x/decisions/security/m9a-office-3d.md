# Security — M9a Kantor 3D (2026-11-16)
- **Hanya baca** (OF-R01): modul `office` tidak punya endpoint tulis; tombol "Buka modul" hanya navigasi dan muncul bila pengguna punya izin halaman tujuan (halaman itu tetap memeriksa izinnya).
- **SSE** (OF-R02): wajib sesi + `office.scene.view`; event dari cabang di luar akses pengguna tidak dikirim (diuji integration); maks 3 aliran per pengguna (429); `Last-Event-ID` divalidasi format uuid.
- **Tanpa data pribadi** (OF-R03): pemetaan outbox → `OfficeEvent` hanya meneruskan kode cabang, nomor dokumen, dan angka; nama/kode pelanggan dibuang (diuji unit & integration).
- **Replay**: baris mart dari cabang di luar akses disaring di server; toko di luar akses → 404; jumlah struk di daftar hari hanya dari cabang yang boleh dilihat.
- Izin `office.scene.view` diberikan ke Direktur, Manajer Ops/Penjualan/Keuangan (ADMIN lewat ALL); bukan untuk kasir/sopir.
