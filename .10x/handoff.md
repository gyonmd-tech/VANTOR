# Handoff → M1b Master Data & Data Hub

M1a selesai (v0.1.0). Untuk M1b, mulai dengan brainstorm singkat lalu spec:
- Master lengkap: kategori, merek, satuan bertingkat + barcode per satuan (DUS/PAK/PCS), supplier & pelanggan (`core.partners` + profil), **banyak alamat per pelanggan** (jawaban pemilik #2), armada, karyawan dasar.
- **Daftar harga per saluran (RETAIL/GROSIR-1/GROSIR-2) & cabang** dengan aturan prioritas: harga cabang > harga umum > harga terbaik sesuai minimum qty (jawaban pemilik #1).
- **Data Hub**: unduh template → unggah CSV/XLSX → pratinjau & cek error → simpan sebagai job; ekspor daftar ke CSV/XLSX; riwayat impor. Data harga asli pemilik masuk lewat sini.
- Data dummy master (Faker id_ID) via seed/simulator ringan.

Pola wajib (M0 + M1a):
- API: modul di `core/<nama>` dengan `public/` (facade, permissions, events); daftarkan izin di `src/modules/permissions.ts`; kode error `*_FORBIDDEN`→403, `*_CONFLICT`/`_DUPLICATE_`→409, `*_NOT_FOUND`→404, lainnya 422.
- Kontrak: **setiap skema form harus menerima output-nya sendiri** (tambahkan ke `roundtrip.test.ts`).
- Web: pakai `components/kit.tsx`; form `useForm<Input, unknown, Output>` + `useId()`; error via `lib/form-errors.ts`; hook URL di dalam `<Suspense>`; UI berizin via `useCan` (aman hydration).
- Test: integration dengan data unik per run; E2E pakai `getByRole`, viewport HP untuk alur lapangan.
