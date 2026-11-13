# Demo lokal dengan Docker Compose

Menjalankan seluruh Vantor ERP (PostgreSQL 16, migrasi + seed, API, web) dalam kontainer, tanpa
Node/pnpm/PostgreSQL di mesin. Deploy ke VPS menyusul (parking lot M7).

Prasyarat: Docker Desktop / Docker Engine dengan Compose v2, dan `.env` di root repo (salin dari
`.env.example`, isi semua `change-me`; `DB_HOST`/`DATABASE_URL` di `.env` tidak dipakai di sini).

Jalankan dari root repo:

```bash
docker compose --env-file .env -f infra/demo/docker-compose.yml up -d --build
```

Buka http://localhost:3000 dan masuk dengan `SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD`.
Kasir toko ada di http://localhost:3000/pos (akun `kasir.bks`, `kasir.cbt`, `kasir.tmb` dengan
`SEED_DEMO_PASSWORD`; aktivasi terminal dari menu Toko → Terminal).

Isi data dummy (master, stok, pembelian, penjualan, distribusi, akuntansi, satu hari kasir toko):

```bash
docker compose --env-file .env -f infra/demo/docker-compose.yml --profile data run --rm data
```

`seed-pos` selalu memakai tanggal hari ini (tanggal bisnis register tidak bisa dimundurkan); jalankan
lagi di hari lain untuk menambah riwayat:

```bash
docker compose --env-file .env -f infra/demo/docker-compose.yml --profile data run --rm data sh -c "uv sync --frozen && uv run seed-pos"
```

Catatan

- Port: web 3000, API 4000, PostgreSQL 5433 (ubah dengan `DEMO_DB_PORT`) supaya tidak bentrok
  dengan PostgreSQL native di 5432. Hentikan `pnpm dev` dulu bila port 3000/4000 dipakai.
- API berjalan dengan `NODE_ENV=production` (cookie `Secure`); browser menganggap `localhost`
  aman, jadi login lewat http://localhost tetap berjalan. Lewat IP LAN perlu HTTPS.
- Target `/api` web dikunci saat build (`API_ORIGIN=http://api:4000`); setelah mengubah kode,
  ulangi `up -d --build`.
- Data tersimpan di volume `vantor-demo_pgdata`. Hapus semuanya: `docker compose -f infra/demo/docker-compose.yml down -v`.
