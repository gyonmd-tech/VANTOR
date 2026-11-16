# ADR-036: Token dari design system Vantor, shell mengambang, satu komponen percakapan

**Status:** Accepted
**Date:** 2026-11-16
**Feature:** v0102-ui
**Author:** 10x-Team (Architect + Staff Engineer)

## Context
Aplikasi memakai warna sendiri (lime #E6F15F, ink #16181A, font Geist) yang berbeda dari design system resmi **Vantor Brand System — ERP** (lime #A3D30F, ink #0F141B, Inter + JetBrains Mono). Pemilik meminta revisi tampilan (sidebar, panel Tanya AI, halaman Asisten AI, Kantor 3D) dan memutuskan aplikasi **mengikuti design system**. Modul berikutnya (HRD dan modul lintas industri lain) akan dibangun di atas shell ini, jadi keputusan tentang token, shell, dan komponen bersama mengikat banyak layar ke depan.

## Decision
1. **Token di satu tempat.** Nilai warna, bayangan, dan font design system dipetakan ke token tema Tailwind 4 yang sudah ada di `apps/web/src/app/globals.css` (nama token aplikasi dipertahankan agar komponen tidak berubah; nilainya diganti). Token baru: `ai` (indigo #4338CA) dan `lime-tint`. Font lewat `next/font` (Inter, JetBrains Mono). Tidak ada salinan design system di repo: nilai disalin sekali dan sumbernya dicatat di komentar.
2. **Shell mengambang** (`AppShell`): sidebar menjadi satu komponen `Sidebar` dengan dua keadaan (lebar/dok) yang dianimasikan lewat lebar CSS + pudar label (tanpa library animasi). Keadaan disimpan di preferensi navigasi yang sudah ada (`useNavPrefs`). Pemilih ruang kerja menjadi popover di sidebar (komponen `usePopover` yang ada).
3. **Satu komponen percakapan** (`AssistantChat`) dipakai panel dan halaman; panel (`AskAiPanel`) menjadi dialog modal native (`<dialog>` + `showModal`) sehingga latar otomatis inert, fokus terjebak, dan Esc menutup; scroll `body` dikunci selama terbuka. Percakapan panel disimpan di state tingkat aplikasi (context) agar bertahan saat panel ditutup.
4. **Kantor 3D layar penuh**: keadaan `immersive` di halaman `/office` yang (a) meminta Fullscreen API pada elemen halaman, (b) menyembunyikan sidebar lewat atribut di shell (`data-immersive`), (c) jatuh ke mode fokus di jendela bila API ditolak. HUD ditulis ulang di atas CSS `vo-` yang ada.

## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
|---|---|---|---|
| Ganti nama token aplikasi ke nama design system (`brand-lime`, `ink-muted`, …) | Satu kosakata dengan design system | Menyentuh ratusan kelas di semua halaman; risiko regresi besar | Nilai yang sama tercapai dengan memetakan nilai ke nama lama |
| Muat `tokens.css` dari artifact design system saat runtime | Selalu sinkron | Ketergantungan jaringan ke luar, offline kasir (M7b) rusak | Aplikasi harus berjalan tanpa internet |
| Library animasi (Framer Motion) untuk sidebar/panel | Animasi pegas lebih kaya | +30–50 kB, gaya baru di codebase | CSS transition cukup untuk lebar & pudar |
| Panel Tanya AI sebagai div `position: fixed` | Kontrol penuh | Harus menulis sendiri jebakan fokus, inert latar, Esc | `<dialog>` native sudah dipakai `Modal` di kit |

## Consequences

### Positive
- Aplikasi, logo, dan kanvas desain memakai warna yang sama; modul baru (HRD dst.) langsung konsisten.
- Panel dan halaman Asisten AI tidak bisa lagi berbeda tampilan (satu komponen).
- Bug latar ter-scroll hilang karena perilaku `<dialog>` modal, bukan kode sendiri.

### Negative
- Lime #A3D30F lebih gelap: semua tangkapan layar & E2E visual lama berubah; StatCard "accent" dan tombol utama terlihat berbeda.
- Ganti font mengubah lebar teks — tabel dan label sempit perlu dicek.

### Risks
- Kontras: lime sebagai latar teks harus selalu dengan `on-lime` (ink) — diperiksa per token (UI-R02).
- Fullscreen API bisa ditolak (iframe, kebijakan browser) → mode fokus sebagai jalan keluar.
- `<dialog>` modal di atas canvas WebGL Kantor 3D: pastikan scene tetap berjalan (tidak dijeda) di belakang panel.

## Dependencies
- Design system **Vantor Brand System — ERP** (artifact `9GXPN5CZ9FwUfv5GjKVtv9`, versi 1794830101-715a); ADR-032 (ruang kerja), ADR-033 (Kantor 3D), ADR-035 (Asisten AI).
- Mengikat: semua modul baru memakai `AppShell` + token ini; perubahan warna resmi berikutnya diubah di design system lalu disalin ke `globals.css`.
