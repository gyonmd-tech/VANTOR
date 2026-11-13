# SDE — M7b POS offline (2026-11-13)

## Dibangun
- `packages/pos-core`: mesin promo (dipindah dari `core/pricing/domain`), aturan register (dipindah dari `pos/domain`), `priceLines`/`receiptFigures` baru; API memakai lewat shim (`pos/domain/pos.ts`, `pricing/domain/promo.ts`). `domain-kit` `uuidv7` memakai Web Crypto agar jalan di browser.
- API: `GET /pos/offline-pack` & `POST /pos/sync` (token perangkat, tanpa cookie), `PosOfflineService` (paket, snapshot harga per hash, jatah nomor ACTIVE/NEXT/EXHAUSTED, `sealPin`), `PosSyncService` (tanda tangan HMAC per orang, override offline jadi token sekali pakai, urutan dengan RETRY, REJECTED disimpan), `PosIssuesService` + `/store/sync-issues`. Alur tulis online dipecah menjadi `*Tx` + opsi `off` (hari, sesi, struk, retur, uang laci) — satu implementasi untuk online & offline.
- Web: `features/pos/offline/engine.ts` (IndexedDB `vantor-pos`, kunci PIN di memori terikat paketnya, antrean, sinkron, kunci 24 jam, hapus saat 403), `app/pos/offline-register.tsx` (masuk PIN, hari/sesi, jual, retur, uang laci, tutup, persetujuan PIN), `public/pos-sw.js` + `features/pos/offline/sw.ts`, tab Perlu dicek, info terminal, strip dashboard, PIN kasir di profil.
- Python `seed-pos --offline` (argon2-cffi + cryptography, kiriman bertanda tangan).

## Penyimpangan dari spec / rencana
- **Satu endpoint `/pos/sync`** (bukan endpoint tulis masing-masing): kejadian offline bisa milik kasir lain (serah-terima), cookie milik satu orang (ADR-028 §4 direvisi).
- **Bukti PIN (ADR-028 §7)** menggantikan "hash PIN di perangkat": paket berisi kunci tanda tangan acak yang disegel dengan keluaran argon2 PIN; terbuka = PIN benar.
- Entitas offline memakai `clientId` sebagai id (hari, sesi, struk, retur) dan **id baris dari terminal**, agar retur offline bisa merujuk struk offline sebelum sinkron.
- Retur offline berlebih (RETURN_EXCEEDS) dicatat penuh di retur; `qtyReturned`/`returnedAmount` struk asal dibatasi (CHECK DB).
- Mode offline UI tanpa tukar barang (server mendukung; tombol menyusul) dan tanpa X report lokal; laporan Z lengkap setelah sinkron.
- Service worker hanya aktif di build produksi (dev: opt-in `localStorage['vantor.pos.sw']`), karena klien dev Next menunggu dev server sebelum hidrasi.
- `/pos` terbuka tanpa sesi login (proxy); aktivasi tetap butuh login.

## Bug yang ditemukan saat verifikasi
- SW: `res.clone()` dipanggil asinkron setelah halaman membaca body → tidak ada yang tersimpan. Clone sebelum mengembalikan respons.
- SW: `serviceWorker.ready` tidak pernah selesai bila /pos dibuka lewat navigasi klien dari /login (URL awal di luar scope) → warm-up lewat worker dari `register()`.
- Kunci tanda tangan dipakai dengan id paket yang lebih baru setelah paket diperbarui saat kasir masuk → kunci kini terikat paket asalnya.
- Build produksi web gagal di `/admin/audit` (tanggal saat prerender) → Suspense (juga memblokir image demo Docker M7a).

## Utang teknis
- TD-37: tukar barang & X report di mode offline (server sudah siap).
- TD-38: kiriman yang ditolak server dihapus dari antrean perangkat (salinan ada di Perlu dicek) — belum ada daftar "ditolak" di kasir.
- TD-39: `seed-pos --offline` tidak membuat retur/cash drop offline.
- TD-40: Playwright `setOffline` tidak memutus fetch halaman yang dikendalikan service worker; tes reload offline dijalankan terhadap build produksi (`E2E_BASE_URL`), tidak di CI.
