# Demo online Vantor (Vercel + Render + Neon)

Demo publik untuk portofolio: pengunjung masuk dengan akun demo per peran, boleh mencoba semua alur bisnis, dan database dikembalikan ke kondisi awal setiap malam.

```
Pengunjung ──► Vercel (web Next.js) ──/api──► Render (API NestJS) ──► Neon (PostgreSQL)
                                                                        ├─ main  : snapshot bersih (tidak pernah dipakai app)
                                                                        └─ demo  : dipakai app, di-reset ke main tiap 01:00 WIB
GitHub Actions (demo-reset.yml) ── Neon API: restore demo ← main
```

## Yang berbeda di mode demo

| Hal | Perilaku |
|---|---|
| Tanggal | "Hari ini" dikunci ke **23 Jan 2026** (hari terakhir data simulasi), jam tetap jam asli. API: `DEMO_TODAY`; browser: `NEXT_PUBLIC_DEMO_TODAY`. |
| Akun | 18 akun demo memakai satu kata sandi publik (ditampilkan di halaman login). `admin` dan `simulator` dinonaktifkan. Peran Simulator dicabut. `direktur` juga mendapat Manajer HRD. |
| Ditutup (403 `DEMO_FORBIDDEN`) | Kelola user & peran, ganti/reset kata sandi, pengaturan, modul, format dokumen, aturan approval, impor Data Hub, menu Sistem, ubah profil/PIN/foto/banner, pengaturan & log Asisten AI. Lihat `apps/api/src/platform/demo/demo-mode.ts`. |
| Asisten AI | Tidak aktif (pengaturan penyedia dikosongkan dan ditutup). |
| Data HR | Dibuat ulang di sekitar tanggal demo agar HRD & penggajian cocok dengan data bisnis. |

## Biaya & batas paket gratis

- **Neon Free:** 1 GB storage, 100 CU-jam/bulan, 10 branch, egress 5 GB/bulan, tidur setelah 5 menit (bangun < 1 detik). Data demo ± 300 MB.
- **Render Free:** 512 MB RAM, tidur setelah 15 menit tanpa pengunjung; **pengunjung pertama menunggu ± 1 menit** saat API bangun. Halaman login menampilkan pesan bila server sedang bangun.
- **Vercel Hobby:** gratis untuk portofolio pribadi.

## Langkah setup (sekali)

Akun dan kata sandi di setiap layanan dibuat sendiri. Jangan commit URL database atau kunci apa pun.

### 1. Neon — database

1. Buat project di <https://console.neon.tech>: region **Asia Pacific (Singapore)**, **Postgres 16**.
2. Branch bawaan `main` = snapshot bersih. Buka **Connect**, matikan *Connection pooling*, salin URL-nya (berakhiran `?sslmode=require`).
3. Isi `.env` lokal:
   ```
   PUBLIC_DEMO_DATABASE_URL=<URL branch main>
   PUBLIC_DEMO_PASSWORD=<kata sandi publik pilihanmu, mis. Coba-Vantor-2026>
   ```
4. Salin data demo lokal ke Neon (butuh `api-demo` mati dan database `vantor_demo` lokal):
   ```powershell
   cd apps/api; node scripts/public-demo-prepare.mjs dump; node scripts/public-demo-prepare.mjs restore
   ```
   `restore` = pg_restore → buat ulang data HR di sekitar 23 Jan 2026 → sanitasi akun.
5. Di Neon, buat branch **`demo`** dengan parent `main`. Salin URL branch `demo` (tanpa pooling) dan tambahkan `&schema=core` di belakangnya — ini `DATABASE_URL` untuk Render.

### 2. Render — API

1. Di <https://dashboard.render.com> → **New › Blueprint**, pilih repo `gyonmd-tech/VANTOR`. Render membaca `render.yaml` (layanan `vantor-api`, Docker, Singapore, Free).
2. Isi nilai yang diminta:
   - `DATABASE_URL` = URL branch `demo` dari langkah 1.5
   - `WEB_ORIGIN` = URL Vercel (isi setelah langkah 3; sementara `https://example.com`)
   - `HR_DATA_KEY` = `vantor-dev-only-hr-data-key-not-for-production` (kunci yang menyegel data HR palsu di database demo; jangan pakai untuk data asli)
3. Deploy. Cek `https://<nama>.onrender.com/api/v1/health` → `{"status":"ok","db":"ok"}`.

### 3. Vercel — web

1. Di <https://vercel.com/new> impor repo yang sama. **Root Directory: `apps/web`** (Vercel membaca `apps/web/vercel.json`).
2. Environment variables (Production):
   - `API_ORIGIN` = `https://<nama>.onrender.com`
   - `NEXT_PUBLIC_DEMO_TODAY` = `2026-01-23`
   - `NEXT_PUBLIC_DEMO_PASSWORD` = sama dengan `PUBLIC_DEMO_PASSWORD`
   - `ENABLE_EXPERIMENTAL_COREPACK` = `1` (agar memakai pnpm versi repo)
3. Deploy, lalu kembali ke Render dan ganti `WEB_ORIGIN` ke URL Vercel.

### 4. GitHub — reset tiap malam

1. Buat API key di Neon (**Account settings › API keys**).
2. Di repo GitHub → **Settings › Secrets and variables › Actions**:
   - Secrets: `NEON_API_KEY`, `NEON_PROJECT_ID`, `NEON_DEMO_BRANCH_ID` (id branch `demo`, `br-…`), `NEON_SEED_BRANCH_ID` (id branch `main`)
   - Variables: `DEMO_RESET_ENABLED` = `true`
3. Jalankan sekali dari tab **Actions › Reset demo publik › Run workflow** untuk mengecek.

## Mengganti data demo

Ubah `vantor_demo` lokal (simulasi, seed), lalu ulangi langkah 1.4 ke branch `main`. Branch `demo` ikut bersih pada reset berikutnya (atau jalankan workflow manual). Bila tanggal terakhir data berubah, samakan `DEMO_TODAY` (Render), `NEXT_PUBLIC_DEMO_TODAY` (Vercel), dan `DEMO_TODAY` saat menjalankan skrip.

## Catatan

- Kantor 3D mode **Live** memakai stream SSE lewat rewrite Vercel; koneksinya bisa terputus setelah beberapa menit dan tersambung ulang otomatis. Mode **Replay** tidak terpengaruh.
- Kasir (`/pos`) butuh terminal yang diaktifkan: masuk sebagai `kepala.toko` → Toko › Terminal & pembayaran → aktivasi, lalu buka `/pos` di tab yang sama.
- Rate limit login dihitung per username + IP; `TRUST_PROXY=true` membuat IP pengunjung terbaca dari proxy Render.
