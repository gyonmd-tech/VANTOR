# ADR-035: Asisten AI — penyedia bebas, registri tool per modul, berjalan sebagai penanya

**Status:** Accepted (2026-11-16) · **Feature:** m9b-assistant · **Author:** 10x-Team (Architect + Security + Product)

## Context
M9 Q4 C memutuskan tanya-jawab bebas lewat LLM dengan tool hanya-baca. Pemilik ingin model bisa diganti kapan saja dari Administrasi (awal: layanan cloud bertarif gratis), asisten sebagai modul untuk semua karyawan, dan — karena Vantor adalah kumpulan modul untuk berbagai jenis usaha — modul-modul berikutnya (HRD, aftersales, PM, …) harus bisa menambah kemampuan asisten tanpa mengubah intinya.

## Decision
1. **Modul API `assistant`** dengan dua adaptor di balik satu antarmuka `LlmProvider.chat()`: **Anthropic** lewat SDK resmi `@anthropic-ai/sdk` (bawaan `claude-opus-5-5`, adaptive thinking, effort `medium`, `fallbacks` untuk `refusal`), dan **kompatibel OpenAI** (`/chat/completions` + tools) untuk layanan gratis, model lokal, dan penyedia lain. Penyedia, base URL, model, harga, batas disimpan per perusahaan di `core.ai_settings`.
2. **API key terenkripsi** AES-256-GCM dengan kunci aplikasi `AI_SETTINGS_KEY` (`.env`); hanya-tulis — tidak pernah dikembalikan, dicatat, atau dikirim ke browser.
3. **Registri tool per modul**: setiap modul mengekspor `AssistantTool[]` (nama, deskripsi netral, skema zod, izin, `run`) dari `public/`; modul `assistant` mengumpulkannya. Tool dijalankan **sebagai penanya** lewat facade/endpoint yang sudah memeriksa izin & cabang; tool tanpa izin tidak dikirim ke model.
4. **Loop tool di server** (maks 5 putaran). Hasil tool menjadi blok data berlabel; tabel, sumber, waktu data, dan tautan di jawaban dibuat dari hasil tool, bukan dari teks model.
5. **Batas & log**: kuota per orang dan per perusahaan dicek sebelum memanggil model; setiap pesan mencatat token, biaya (harga di pengaturan × `usage`), penyedia/model, durasi, umpan balik; retensi 90 hari.
6. **Streaming ke browser** lewat SSE (`POST /assistant/ask` mengalirkan langkah tool lalu jawaban), mengikuti pola ADR-034.

## Alternatives Considered
| Alternatif | Pro | Kontra | Kenapa tidak |
|---|---|---|---|
| Hanya Claude | Satu SDK, kualitas tinggi | Berbayar sejak awal | Pemilik: model bebas, awal gratis |
| Hanya kompatibel OpenAI (termasuk untuk Claude) | Satu adaptor | Kehilangan fitur Claude (fallback, effort, caching) | SDK resmi untuk Claude |
| SQL bebas / text-to-SQL | Fleksibel | Melanggar batas izin & modul, risiko kebocoran | Tool terkurasi per modul |
| Daftar tool dikodekan di modul assistant | Sederhana | Modul baru harus mengubah inti | Registri per modul (arah produk lintas industri) |
| Key disimpan polos di DB | Mudah | Bocor lewat cadangan/akses DB | Terenkripsi, hanya-tulis |

## Consequences
**Positif:** ganti model tanpa ubah kode; biaya terukur per model; modul baru menambah kemampuan asisten sendiri; izin aplikasi berlaku juga untuk AI.
**Negatif:** dua adaptor dirawat; kualitas jawaban bergantung model yang dipilih (model gratis lebih lemah memakai tool).
**Risiko:** data keluar ke penyedia cloud (peringatan di Administrasi, AI-R03 membatasi isi); prompt injection lewat data (hasil tool sebagai data, tanpa tool tulis); kuota layanan gratis berubah (pesan jelas, batas sendiri).

## Dependencies
ADR-031 (mart analitik), ADR-032 (ruang kerja), ADR-034 (pola SSE), RBAC (`docs/foundation/08-keamanan-dan-akses.md`). Membatasi: modul baru yang ingin terjangkau asisten wajib mendaftarkan tool hanya-baca berizin di `public/`.
