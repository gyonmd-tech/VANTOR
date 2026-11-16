# Spec: M9b — Asisten AI

**Tanggal:** 2026-11-16 · **Status:** Desain disetujui pemilik (3 bagian) · **Feature slug:** `m9b-assistant` · **Rilis:** v0.10.1 (± 2 minggu), sesudah M9a v0.10.0
**Keputusan brainstorm:** Q1 **B** analitik + pencarian operasional, tool berjalan dengan izin & cabang penanya; Q2 (pemilik) model bebas diatur di Administrasi, biaya dihitung dari harga per model, awal pakai model gratis; Q3 **B** layanan cloud bertarif gratis lewat API kompatibel OpenAI (untuk sekarang); Q4 (pemilik) ruang kerja / modul baru "Asisten AI" untuk semua karyawan; Q5 **A** kartu ruang kerja + tombol "Tanya AI", tidak dihitung saat menentukan tujuan setelah masuk; Q6 **A** batas per orang + perusahaan, log lengkap 90 hari; Q7 **A** jawaban teks + tabel + sumber & waktu data + tautan.
**Dasar:** M9 Q4 **C** (narasi template + tanya-jawab LLM), `docs/foundation/11-ai-office-3d.md` §4, ADR-031 (mart), ADR-032 (ruang kerja), ADR-033 (Kantor 3D), ADR-035 (Asisten AI). **Arah produk** (ROADMAP, 2026-11-16): modul kerja lintas industri — tool asisten didaftarkan per modul.

## Scope
| # | Fitur |
|---|---|
| A1 | **Ruang kerja "Asisten AI"** (`/assistant`), izin `assistant.chat.use` untuk semua peran; kartu di `/start`, tidak dihitung oleh `landingAfterLogin` (kasir/sopir tetap langsung ke `/pos` / `/driver`); tombol **Tanya AI** di kepala aplikasi, layar kasir, halaman sopir → panel samping; tombol **Tanya Vantor AI ›** di narator Kantor 3D |
| A2 | **Pengaturan per perusahaan** `core.ai_settings`: aktif, penyedia (`anthropic` \| `openai_compatible`), base URL, model, API key **terenkripsi** (AES-256-GCM, kunci dari `.env` `AI_SETTINGS_KEY`; hanya-tulis — respons hanya `keySet: true`), harga per 1 jt token masuk/keluar + mata uang + kurs, batas per orang/hari, batas perusahaan/hari (Rp; model berharga 0 → jumlah pertanyaan) |
| A3 | **Adaptor penyedia** satu antarmuka `chat({system, messages, tools}) → {text, toolCalls, usage}`: Anthropic lewat SDK resmi `@anthropic-ai/sdk` (bawaan `claude-opus-5-5`, adaptive thinking, `output_config.effort` `medium`, fallback saat `refusal`); kompatibel OpenAI lewat satu adaptor HTTP (`/chat/completions` + tools); uji koneksi (waktu jawab + dukungan tool) |
| A4 | **Registri tool per modul**: setiap modul mendaftarkan tool hanya-baca (`AssistantTool`: nama, deskripsi netral, skema zod, izin, `run(actor, input) → {rows, summary, source, link, dataAt}`). Tool yang izinnya tidak dimiliki penanya **tidak dikirim** ke model. M9b mengisi ± 8 tool: `ringkasan_penjualan`, `produk_teratas`, `posisi_stok`, `stok_kritis`, `umur_piutang`, `piutang_pelanggan`, `status_dokumen` (PO, SO, faktur, GR, trip), `trip_hari_ini`, `ringkasan_toko` |
| A5 | **Loop tool di server** maks 5 putaran; hasil tool dibungkus sebagai data (bukan instruksi); riwayat dikirim 6 giliran terakhir; pertanyaan ≤ 1.000 karakter; instruksi sistem netral industri (nama perusahaan, modul aktif, tanggal hari ini, aturan jawaban) |
| A6 | **API**: `POST /assistant/ask` (SSE: langkah tool → jawaban akhir), `GET /assistant/conversations[/:id]`, `POST /assistant/messages/:id/feedback`, `GET /assistant/quota`; Admin: `GET/PUT /assistant/settings`, `POST /assistant/settings/test`, `GET /assistant/usage`, `GET /assistant/logs[/:id]`, `DELETE /assistant/logs/:id` |
| A7 | **Jawaban**: teks model + **tabel dari hasil tool** (bukan karangan model) + **Sumber · data per …** + tombol **Buka di … ›** (tautan dari tool, hanya bila penanya berizin ke halamannya) + 👍/👎 |
| A8 | **Halaman `/assistant`** (design system biasa): riwayat percakapan, percakapan baru, sisa kuota, contoh pertanyaan sesuai izin, status langkah saat menunggu, pesan keadaan khusus (kuota habis, layanan tak terhubung, belum diaktifkan, di luar izin), catatan pencatatan; tampilan HP |
| A9 | **Administrasi › Asisten AI** (Admin): pengaturan + isian siap pakai model Claude (Opus 5.5 $4/$20, Sonnet 5.5 $2/$10, Haiku 5.5 $0,10/$0,50), uji koneksi, peringatan penyedia non-lokal, pemakaian 30 hari (pertanyaan, token, biaya, per orang, 👍/👎), log (saring pengguna/tanggal/👎, rincian tool, hapus), perbandingan perkiraan biaya bulanan per model dari pemakaian nyata |
| A10 | **Log & retensi**: `core.ai_conversations`, `core.ai_messages` (pertanyaan, jawaban, tool + ringkasan hasil, token masuk/keluar, biaya, penyedia/model, durasi, umpan balik); dihapus otomatis > 90 hari |

## Aturan
- AI-R01: asisten hanya membaca — tidak ada tool tulis; tautan hanya navigasi.
- AI-R02: setiap tool berjalan sebagai penanya (izin + akses cabang yang sama dengan endpoint biasa); tool tanpa izin tidak dikirim ke model; percobaan memanggil tool di luar daftar ditolak.
- AI-R03: tidak pernah dikirim ke penyedia: password, token, API key, NIK/telepon/alamat pelanggan, data karyawan; hanya pertanyaan, hasil tool seperlunya, instruksi sistem.
- AI-R04: hasil tool = data, bukan perintah (instruksi sistem melarang mengikuti instruksi di dalam data).
- AI-R05: batas per orang & perusahaan dicek **sebelum** memanggil model; pemakaian dicatat dari `usage` penyedia.
- AI-R06: API key tidak pernah keluar dari server (respons, log, audit hanya `keySet`).
- AI-R07: isi log hanya untuk `assistant.log.view` (Admin); pengguna diberi tahu bahwa pertanyaan dicatat.

## Data
`core.ai_settings` (1 baris per perusahaan), `core.ai_conversations` (pengguna, judul, dibuat, diperbarui), `core.ai_messages` (percakapan, peran, teks, tool JSON ringkas, token, biaya, penyedia/model, durasi_ms, umpan balik, dibuat); index (company, created_at) untuk retensi & pemakaian. Izin `assistant.chat.use`, `assistant.settings.manage`, `assistant.log.view`.

## Test
Unit: adaptor (bentuk permintaan/respons kedua penyedia dengan HTTP tiruan, hitung biaya), registri (penyaringan per izin), enkripsi key, ruang kerja tidak mengubah tujuan masuk. Integration (penyedia tiruan): kasir tidak menerima tool keuangan; tool menolak cabang di luar akses; loop memanggil tool lalu menjawab; batas per orang/perusahaan → pesan; log & biaya tercatat; key tidak pernah ada di respons; Admin-only endpoint 403. E2E (penyedia tiruan): tanya → langkah → jawaban + tabel + tautan; Admin mengatur penyedia & melihat log; non-Admin tidak bisa membuka pengaturan. Uji nyata: ± 20 pertanyaan contoh dengan layanan gratis pilihan pemilik, hasil dicatat apa adanya di review.

## Di luar scope
Tool tulis/draf dokumen, konteks halaman di panel "Tanya AI", grafik di jawaban, suara, model lokal terpasang otomatis, asisten di luar modul yang sudah ada (modul baru mendaftarkan tool-nya sendiri).
