# SDE — M9b Asisten AI (2026-11-16)

## Dibangun
- **Contracts** `assistant.ts`: skema pengaturan (penyedia, base URL, model, key hanya-tulis, harga per 1 jt token, mata uang/kurs, batas), preset Claude Opus/Sonnet/Haiku 5.5 + model gratis/lokal, `aiCostIdr`, tanya/jawab/aliran SSE, kuota, pemakaian, log. Izin `assistant.chat.use` (semua peran), `assistant.settings.manage`, `assistant.log.view`; ruang kerja `asisten` (`landing: false`).
- **Platform** `AssistantToolRegistry` (pola DataHub): tiap modul mendaftarkan alat hanya-baca + pencarian dokumen per nomor; `forActor(perms)` menyaring per izin. Modul baru (HRD, aftersales, …) cukup mendaftarkan alatnya sendiri.
- **Alat** (berjalan lewat service modul masing-masing sebagai penanya): `ringkasan_penjualan`, `umur_piutang`, `ringkasan_toko` (Analitik), `cari_stok`, `stok_kritis` (Gudang), `piutang_pelanggan` (Penjualan), `trip_hari_ini` (Distribusi), `status_dokumen` (SO, faktur, PO, GR, trip — dari lookup modul).
- **Penyedia**: Claude lewat `@anthropic-ai/sdk` (effort `medium`, fallback sisi server untuk model generasi baru, tanpa parameter `thinking`; blok thinking dikirim balik apa adanya); kompatibel OpenAI lewat satu adaptor HTTP (`/chat/completions` + tools; pesan penyedia dikirim balik apa adanya → `thought_signature` Gemini; 1× coba ulang untuk 500/502/503; pesan galat penyedia dengan key disamarkan; balasan tanpa `choices` = galat).
- **Loop** `AssistantService`: batas dicek sebelum model; ≤ 5 putaran; hasil alat dalam `<data_alat>` (≤ 12 rb karakter); riwayat 6 giliran teks; instruksi sistem netral industri (nama perusahaan, modul penanya, tanggal); galat domain alat diteruskan sebagai pesan; log `ai_messages` (langkah, token, biaya Rp, durasi). `AssistantAdminService`: pengaturan (key AES-256-GCM, audit hanya `keySet`), uji koneksi (25 dtk), pemakaian 30 hari + perbandingan biaya per preset, log + rincian + hapus, retensi 90 hari (worker 6 jam).
- **API** `POST /assistant/ask` (SSE: conversation → step… → answer/error; galat sebelum aliran = HTTP biasa), riwayat sendiri, umpan balik, kuota; endpoint Admin.
- **Web** `/assistant` (riwayat, percakapan `?c=`, contoh per izin, sisa kuota, langkah, keadaan khusus, HP), panel samping **Tanya AI** (sidebar, header HP, kasir, sopir), **Tanya Vantor AI ›** di narator Kantor 3D, **Administrasi › Asisten AI** (Pengaturan / Pemakaian / Log).
- `scripts/assistant-trial.mjs`: uji nyata sebagai pengguna sungguhan, hasil ke JSON (`ONLY=…` untuk sebagian).

## Penyimpangan dari spec / rencana
- Alat `produk_teratas` & `posisi_stok` di spec digabung: produk teratas ada di `ringkasan_penjualan`, posisi stok = `cari_stok`.
- Batas perusahaan: model berbayar → anggaran Rp; model gratis (harga 0) → jumlah pertanyaan (keduanya bisa diatur; yang tidak berlaku dinonaktifkan di form).
- Next.js `/api` proxy: `experimental.proxyTimeout` 150 dtk (bawaan 30 dtk memutus jawaban multi-putaran).
- Perbaikan lintas modul: `/start` dan kepala aplikasi membuka `/login?expired=1` saat sesi kedaluwarsa (proxy mengizinkannya walau cookie lama masih ada).

## Utang teknis
- TD-54: menutup aliran di browser tidak menghentikan loop di server (jawaban tetap dibuat & dicatat). Teruskan `AbortSignal` ke penyedia.
- TD-55: tier gratis membatasi permintaan per menit; hanya 1× coba ulang — antrean/backoff per perusahaan bila banyak pengguna.
- TD-56: `piutang_pelanggan` mencari lewat `searchCustomers` (hanya pelanggan aktif berdaftar harga); belum ada tes integrasi pencarian nama dengan data piutang; tombol Tanya AI di layar kasir/sopir belum diuji E2E.
- TD-57: teks jawaban hanya mendukung paragraf, daftar, dan **tebal**; grafik mini di jawaban (spec: nanti).
