# 00 — Panduan Dokumentasi (Aturan Main)

> Dokumen ini menjelaskan **cara kita menulis dan merawat dokumen** supaya project tetap konsisten walaupun dikerjakan berbulan-bulan, dengan jeda, atau oleh orang yang berbeda.
> Prinsipnya: **dokumen adalah memori project.** Kalau suatu hal tidak tertulis, anggap belum diputuskan.

---

## 1. Tiga jenis dokumen

| Jenis | Folder | Sifat | Contoh | Siapa yang mengubah |
|---|---|---|---|---|
| **Dasar (Foundation)** | `docs/foundation/` | Stabil. Menjawab "apa dan kenapa". | Visi, arsitektur, model data, standar | Hanya lewat **ADR** atau revisi tercatat |
| **Hidup (Living)** | `docs/living/`, `docs/modules/`, `CHANGELOG.md` | Berubah terus mengikuti progres. | Roadmap, jurnal kerja, risiko, spek modul | Diupdate di setiap sesi kerja |
| **Keputusan (Decision)** | `.10x/adrs/`, `.10x/decisions/` | Tidak diubah setelah diterima. Kalau berubah, buat yang baru. | ADR-001 Modular monolith | Ditulis saat ada keputusan struktural |

Ada juga **bahan mentah** di `docs/cases/`, yaitu temuan lapangan (wawancara, foto nota, SOP perusahaan) yang nantinya diolah menjadi spek modul.

## 2. Alur pengetahuan

```mermaid
flowchart LR
    A[Kasus lapangan<br/>docs/cases/] --> B[Spek modul<br/>docs/modules/]
    B --> C{Mengubah struktur?}
    C -- Ya --> D[ADR baru<br/>.10x/adrs/]
    D --> E[Update dokumen dasar<br/>docs/foundation/]
    C -- Tidak --> F[Implementasi]
    E --> F
    F --> G[CHANGELOG + jurnal kerja<br/>+ ROADMAP]
```

Artinya: **riset → spek → (keputusan) → kode → catatan.** Kode tidak boleh mendahului spek.

## 3. Kapan dokumen diupdate

| Dokumen | Pemicu update | Frekuensi |
|---|---|---|
| `living/jurnal-kerja.md` | Setiap selesai sesi kerja (5 menit) | Tiap sesi |
| `living/ROADMAP.md` | Task atau milestone selesai, atau scope berubah | Mingguan / per milestone |
| `CHANGELOG.md` | Fitur selesai dan sudah di-merge | Per fitur |
| `modules/<modul>.md` | Ada kasus baru, aturan bisnis baru, atau sebelum modul mulai dikerjakan | Saat riset |
| `living/risk-register.md` | Ada risiko baru atau risiko lama terjadi | Saat muncul |
| `living/parking-lot.md` | Muncul ide yang **bukan** untuk milestone sekarang | Saat muncul |
| `living/glosarium.md` | Muncul istilah bisnis baru | Saat muncul |
| `foundation/*` | Ada ADR yang mengubah isinya | Jarang |
| `.10x/status.md` & `handoff.md` | Pindah fase atau mengakhiri sesi | Tiap sesi |

## 4. Status dokumen

Setiap dokumen dasar dan spek modul punya header status:

| Status | Arti |
|---|---|
| `Draft` | Sedang ditulis, boleh berubah bebas |
| `Review` | Siap dibaca, menunggu persetujuan |
| `Ready` | Disetujui. Untuk spek modul, artinya **boleh mulai dikoding** (Definition of Ready) |
| `Stable` | Sudah diimplementasikan dan sesuai kenyataan |
| `Superseded` | Digantikan dokumen lain (cantumkan tautannya) |

## 5. Gaya penulisan

1. **Bahasa:** dokumen dalam Bahasa Indonesia. Nama kode, tabel, API dan variabel dalam **Bahasa Inggris** (lihat [glosarium](living/glosarium.md) untuk padanannya).
2. **Kalimat pertama menjawab "ini apa".** Pembaca harus paham isi dokumen dari dua baris pertama.
3. **Tabel lebih baik daripada paragraf** untuk perbandingan, daftar aturan, dan matriks.
4. **Diagram memakai Mermaid**, supaya bisa diedit sebagai teks dan tampil di GitHub/VS Code.
5. **Satu fakta, satu tempat.** Jangan menyalin isi dari dokumen lain, cukup tautkan. Kalau dua dokumen bertentangan, urutan kebenarannya **ADR > foundation > modules > lainnya**.
6. **Tanggal absolut** (2026-11-08), bukan "minggu lalu".
7. **Hindari "TBD" tanpa pemilik.** Tulis sebagai pertanyaan terbuka di bagian *Pertanyaan Terbuka* spek modul.

## 6. Ritual kerja yang mencegah project putus di tengah jalan

| Ritual | Kapan | Isi |
|---|---|---|
| **Buka sesi** | Awal kerja | Baca `.10x/handoff.md` dan entri terakhir `jurnal-kerja.md`, lalu pilih 1 task dari ROADMAP |
| **Tutup sesi** | Akhir kerja | Tulis 3 baris di jurnal (selesai / macet / berikutnya) dan commit |
| **Review mingguan** | Tiap Minggu, 20 menit | Update ROADMAP, cek risiko, pindahkan ide ke parking lot |
| **Demo milestone** | Akhir milestone | Rekam video 3–5 menit dari alur yang berjalan, tag rilis `v0.X.0`, update CHANGELOG |

**Aturan scope:** selama satu milestone berjalan, ide baru **masuk parking lot** dan tidak langsung dikerjakan. Ini aturan paling penting agar project selesai.

## 7. Template yang tersedia

- [Template spek modul](modules/_template-spek-modul.md)
- [Template kasus lapangan](cases/_template-kasus.md)
- Template ADR ada di [.10x/adrs/README.md](../.10x/adrs/README.md)
