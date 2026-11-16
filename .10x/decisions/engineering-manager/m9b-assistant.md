# Engineering Manager — M9b Asisten AI (2026-11-16)

Spec `specs/2026-11-16-m9b-assistant-design.md` · ADR-035 · branch `feat/m9b-assistant` dari `main` (v0.10.0) · rilis v0.10.1 (± 2 minggu).

## Tugas (berurutan)
1. **Contracts & data**: izin `assistant.*`, DTO (pengaturan, percakapan, pesan, langkah, kuota, pemakaian), tipe `AssistantTool`; ruang kerja "Asisten AI" (tidak dihitung `landingAfterLogin`); migrasi `ai_settings`, `ai_conversations`, `ai_messages`; enkripsi key (`AI_SETTINGS_KEY`); unit
2. **Adaptor penyedia**: Anthropic (SDK resmi) + kompatibel OpenAI, uji koneksi, hitung biaya; unit dengan HTTP tiruan
3. **Registri tool + loop**: tool modul penjualan/stok/piutang/dokumen/trip/toko (± 8), penyaringan per izin, loop maks 5, batas per orang/perusahaan, log; integration dengan penyedia tiruan
4. **API**: `POST /assistant/ask` (SSE), riwayat, umpan balik, kuota; Admin: pengaturan, uji, pemakaian, log, hapus; retensi 90 hari; integration (izin, key tidak pernah kembali)
5. **Web**: `/assistant`, panel "Tanya AI" (header, kasir, sopir), tombol di narator Kantor 3D; E2E dengan penyedia tiruan
6. **Web Admin**: Administrasi › Asisten AI (pengaturan, isian siap pakai Claude, uji koneksi, peringatan non-lokal, pemakaian, log, perbandingan biaya); E2E
7. **Uji nyata & rilis**: ± 20 pertanyaan contoh dengan layanan gratis pilihan pemilik (pemilik mengisi key sendiri), hasil dicatat apa adanya; review, README, CHANGELOG `[0.10.1]`, status/handoff; tanya pemilik sebelum merge/tag/push

## Risiko
- Kualitas model gratis memakai tool — diukur di tugas 7; mitigasi: deskripsi tool tegas, maks 8 tool, tabel dari hasil tool.
- Kebocoran izin lewat tool — integration per peran wajib sebelum web.
- Kuota/syarat layanan gratis berubah — pesan jelas + batas sendiri; ganti penyedia lewat pengaturan.
