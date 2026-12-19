# Vantor

Vantor adalah brand untuk sistem ERP: logo bersudut tajam dengan simbol "V" gelap dan satu aksen hijau lime, wordmark geometris yang lebar, dan antarmuka netral yang menjaga data tetap jadi fokus. Halaman ini adalah acuan tunggal untuk tampilan web, dashboard, landing page, favicon, dan dokumen.

> Dibuat dari satu gambar logo. Bentuk logo di-trace langsung dari gambar itu menjadi SVG. Warna (HEX) dan proporsi adalah estimasi; cocokkan dengan file vektor asli (AI/SVG/PDF) sebelum dijadikan standar final.

## Gunakan sistem ini

- **Logo dan ikon siap pakai:** buka tab Assets. Semua file berformat SVG atau PNG transparan dan dapat diunduh.
- **Tampilan contoh:** tab Components berisi contoh login, dashboard, landing page, header web, favicon/app icon, dan varian logo.
- **Token:** tab Colors, Typography, dan Spacing berisi nilai untuk dipakai di CSS.

## Isi brand

**Kepribadian:** presisi, modern, efisien, tegas, dapat diandalkan.

**Suara:** bahasa Indonesia yang ringkas dan langsung. Kalimat pendek, kata kerja aktif, tanpa seruan berlebihan. Label tombol berupa kata kerja ("Simpan", "Setujui", "Buat Pesanan"). Pesan error menyebut apa yang salah dan cara memperbaikinya.

## Fondasi visual

**Warna.** 60% netral terang (`surface-page`, `surface-card`), 30% `brand-ink`, maksimal 10% `brand-lime`. Lime hanya untuk aksi utama, item aktif, dan satu sorotan data per layar. Teks di atas lime selalu `on-lime`. Jangan pakai lime sebagai warna teks di atas putih.

**Status.** `success`, `warning`, `danger`, `info` dipakai untuk status data dan selalu disertai label teks. Warna sukses dibuat lebih gelap dari lime merek agar tidak tertukar, dan nilai status disesuaikan agar teksnya lulus kontras 4,5:1.

**Tipografi.** Inter untuk antarmuka, JetBrains Mono untuk nomor dokumen dan kode. Basis 14 px. Angka memakai `font-variant-numeric: tabular-nums` dan rata kanan. Wordmark Vantor tidak pernah diketik ulang; selalu pakai file logo.

**Bentuk.** Sudut diagonal sekitar 50° mengikuti simbol logo. Komponen UI tetap persegi dengan radius kecil (6 sampai 12 px) agar tabel dan form padat tetap rapi. Panel diagonal besar hanya untuk latar login, hero, banner, dan sampul dokumen.

**Latar.** Panel diagonal tembus pandang abu-abu dingin di atas dasar putih keabu-abuan (lihat `vantor-background-1920x1080.jpg`). Area kerja (tabel, form, laporan) polos tanpa dekorasi.

**Bayangan.** Lembut dan netral (`shadow-card`, `shadow-pop`). Tanpa glow, tanpa outline pada logo.

## Logo

Lima varian, pilih menurut latar:

| Varian | Latar | File |
| --- | --- | --- |
| Primer (gradasi) | Putih, Cloud, hero | `vantor-logo-primary` |
| Flat | Header aplikasi, PDF, email, ukuran kecil | `vantor-logo-flat` |
| Reversed | Sidebar gelap, footer, banner gelap | `vantor-logo-reversed` |
| Mono hitam | Stempel, cetak satu warna, di atas lime | `vantor-logo-mono-black` |
| Mono putih | Di atas foto atau warna gelap pekat | `vantor-logo-mono-white` |

**Clear space:** minimal 1 X di semua sisi, dengan X = tinggi huruf kapital "V" pada wordmark (sekitar 0,65 kali tinggi logo). **Ukuran minimum:** logo horizontal 120 px lebar (30 mm cetak); simbol saja 24 px; favicon 16 px memakai simbol saja.

Jangan: mengetik ulang wordmark, meregangkan atau memutar logo, mengganti warna aksen, menambah bayangan atau outline, menaruh logo gelap di atas latar gelap, atau memisahkan aksen lime sebagai ornamen.

## Ikonografi

File sumber tidak menyertakan set ikon. Rekomendasi: ikon garis (stroke) 1,5 px dengan sudut bulat, misalnya Lucide, berukuran 16 atau 20 px, berwarna `ink-muted`, dan `ink` saat aktif. Jangan mewarnai ikon dengan lime.

## Memasang di web

```html
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#0F141B">
<meta property="og:image" content="https://domain-anda/vantor-og-1200x630.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
```

```json
{
  "name": "Vantor ERP",
  "short_name": "Vantor",
  "theme_color": "#0F141B",
  "background_color": "#F4F5F8",
  "display": "standalone",
  "icons": [
    {"src": "/icon-192.png", "sizes": "192x192", "type": "image/png"},
    {"src": "/icon-512.png", "sizes": "512x512", "type": "image/png"},
    {"src": "/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}
  ]
}
```

`favicon.svg` otomatis berganti ke simbol putih pada tab browser bertema gelap. Format `.ico` tidak termasuk di sini; browser modern cukup dengan SVG dan PNG di atas. Jika perlu `.ico` untuk browser lama, buat dari `favicon-32.png`.

## Yang belum ada

- File vektor asli dan nama font wordmark (wordmark saat ini berupa hasil trace, bukan font).
- Nilai warna resmi dari pemilik brand.
- Set ikon antarmuka dan ilustrasi.
