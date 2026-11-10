# Designer — Vantor Design System v1 (2026-11-10)

**Sumber:** gambar referensi pemilik (dashboard leasing) → arah disetujui pemilik ("Setuju, lanjutkan").
**Kanvas mockup:** https://claude.ai/artifact/94pSQTX7HvYWoqWNd6q5sG (Fondasi, Komponen, Dashboard Kepala Gudang, Dashboard Kepala Toko HP).

## Prinsip
1. Tiga lapis tanpa bayangan: canvas `#E9E7E2` → panel `surface` putih (radius 24) → kartu `surface-2` `#F4F3EF` (radius 16).
2. Aksi utama **ink** `#16181A` (satu per area). Aksen **limau** `#E6F15F` hanya untuk yang butuh perhatian pengguna (antrean approval, barang datang, tahap pertama/akhir alur) — maks. 1–2 per layar, teks di atasnya selalu ink.
3. Status = latar lembut + teks gelap + titik (success/warning/danger/info), tidak pernah warna saja.
4. Angka besar tipis (light 300) + label kecil abu; uang memakai prefiks "Rp" kecil. Kode/rak/batch/nomor dokumen = Geist Mono.
5. Semua kontrol berbentuk pil; tinggi sentuh 44 px (36 px untuk tabel/aksi sekunder). Isian radius 10.
6. Tabel: header di surface-2, badan putih, garis 1 px, angka rata kanan & tabular, gulir horizontal di dalam kotak.

## Implementasi (kode)
- Token: `apps/web/src/app/globals.css` (nama lama dipertahankan agar halaman lama ikut; baru: `surface-2`, `accent`, `*-soft`, `*-dot`, `info`, radius `panel/tile/card/field`). Mode gelap disediakan.
- Primitif: `components/ui.tsx` (Button variant primary/secondary/ghost/accent/danger + size, Input, Select, Field, Badge tone+dot, CountBadge, Code, Card, Alert).
- Pola: `components/kit.tsx` (PageHeader, Panel, Modal, SearchInput, DataTable, Tabs pil, StatCard tone accent/danger/warning + href, Notice, Pager, Avatar, EmptyState); ikon `components/icons.tsx`.
- Shell: sidebar kartu (menu aktif ink, "Segera hadir" per milestone, kartu limau antrean approval, kartu pengguna + keluar); HP: header + strip menu pil.
- Dashboard `/dashboard` (halaman awal setelah login) disusun menurut izin: tampilan gudang (pengelola transfer), tampilan toko (kepala toko), antrean approval (penyetuju), tautan cepat (lainnya). Data: `GET /api/v1/inventory/summary`.

## Rencana dashboard per peran
| Peran | Sekarang | Nanti |
|---|---|---|
| Direktur | KPI + nilai per gudang + approval | Omzet, margin, piutang (M4/M5) |
| Manajer Operasional | Tampilan gudang semua cabang + approval L2 | — |
| Kepala Gudang | Tampilan gudang | Penerimaan PO hari ini (M3) |
| Kepala Toko | Tampilan toko | Penjualan kasir hari ini (M7) |
| Purchasing | KPI stok + perlu dipesan | PO berjalan, GR (M3) |
| Penjualan / Keuangan | KPI stok | SO, limit kredit, piutang (M4/M5) |
| Kasir | Tautan cepat | Langsung ke POS (M7) |

## Revisi 1 (2026-11-10) — dropdown, tanggal, sidebar bertingkat
Masukan pemilik: dropdown belum didesain & lebarnya tidak konsisten, input tanggal belum didesain, sidebar kurang modern. Mockup artboard 05/06 disetujui ("Setuju, terapkan").
- **Tema:** terang selalu (tidak ikut mode gelap OS); token gelap hanya lewat `<html data-theme="dark">`.
- **Dropdown** (`components/dropdown.tsx`): combobox ARIA (tombol + listbox), menu melayang `position: fixed` (tidak terpotong modal), cari otomatis > 7 opsi, grup, deskripsi baris kedua, centang, keyboard. `variant="filter"` = pil yang mengikuti isi (160–280 px) dengan prefiks abu & hitam saat aktif; `variant="field"` = mengisi kolom form. `FormDropdown` untuk react-hook-form. `<select>` bawaan tidak dipakai lagi.
- **Tanggal** (`components/date-picker.tsx`): `DateInput` (kalender Senin-awal, "10 Nov 2026", hari ini/besok/awal bulan depan) dan `DateRangeInput` (preset + Terapkan). Nilai tetap ISO `YYYY-MM-DD` (Jakarta).
- **Popover** satu-satunya elemen berbayangan (`components/popover.tsx`).
- **Sidebar bertingkat** (`features/shell/*`): modul punya sub-menu (Inventory, Administrasi dengan sub-grup), grup halaman aktif terbuka sendiri, sub-menu aktif putih + garis hitam, modul "segera hadir" bertag milestone putus-putus, cari menu Ctrl K, mode ringkas (ikon) dengan flyout, laci HP dengan ubin 2 kolom. Preferensi (ringkas, grup terbuka) per pengguna di localStorage. Tab di atas halaman Inventory/Administrasi dihapus.
- **Pencarian di bar filter** memakai `SearchInput` pil.
