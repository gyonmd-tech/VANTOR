# 07 — Standar Engineering

**Status:** Review · **Versi:** 1.0 · **Tanggal:** 2026-11-08 · **Pemilik:** Staff Engineer

> Aturan menulis kode di Sinergi ERP supaya modul ke-1 dan modul ke-10 terasa ditulis oleh orang yang sama. Kalau ragu, **ikuti pola modul yang sudah ada**. Kalau polanya perlu diubah, tulis ADR.

---

## 1. Bahasa & penamaan

| Hal | Aturan | Contoh |
|---|---|---|
| Kode, tabel, API, commit | Bahasa Inggris | `postGoodsReceipt`, `inventory.stock_movements` |
| Teks UI & dokumen | Bahasa Indonesia (siap i18n: teks UI lewat file pesan, bukan hardcode di komponen) | "Simpan & Ajukan" |
| Istilah bisnis | Pakai padanan di [glosarium](../living/glosarium.md), **jangan berganti-ganti** | Selalu `GoodsReceipt`, bukan kadang `Receiving` |
| File TS | kebab-case | `goods-receipt.service.ts` |
| Class/Type | PascalCase | `GoodsReceipt`, `PostGoodsReceiptCommand` |
| Variabel/fungsi | camelCase, kata kerja untuk fungsi | `calculateMovingAverage()` |
| Konstanta & kode error | UPPER_SNAKE | `INV_INSUFFICIENT_STOCK` |
| Python | PEP 8, snake_case | `generate_sales_orders()` |

## 2. TypeScript

- `strict: true`, `noUncheckedIndexedAccess: true`. Tidak boleh ada `any` (pakai `unknown` lalu dipersempit).
- **Uang dan qty tidak boleh memakai `number`.** Pakai `Money`/`Quantity` dari `packages/domain-kit` (berbasis decimal.js). Pembulatan: uang 2 desimal half-up di akhir perhitungan baris, bukan di tengah.
- Fungsi domain murni dan deterministik: waktu dan ID diinjeksikan (`Clock`, `IdGenerator`), bukan memanggil `new Date()` langsung.
- Error bisnis memakai class `DomainError(code, message, details)`, bukan `throw new Error('...')`.
- Gunakan hasil eksplisit di domain (`Result<T, DomainError>`) untuk validasi. Exception hanya untuk kondisi yang benar-benar tidak terduga.

## 3. API (REST)

| Aturan | Contoh |
|---|---|
| Prefix versi | `/api/v1/...` |
| Resource jamak, kebab-case | `GET /api/v1/purchase-orders` |
| Aksi status = sub-resource kata kerja | `POST /api/v1/purchase-orders/{id}/submit`, `/approve`, `/post`, `/cancel` |
| Daftar | Query `?page=1&pageSize=50&sort=-documentDate&status=APPROVED&q=...`. Respons `{ data, meta: { page, pageSize, total } }` |
| Error | RFC 9457: `{ type, title, status, code, detail, errors[] }` |
| Idempotensi | Header `Idempotency-Key` wajib untuk `/post`, pembayaran, dan transaksi POS |
| Konkurensi | Body update membawa `version`. Jika tidak cocok, kembalikan `409 CONFLICT` |
| Kontrak | DTO didefinisikan **sekali** di `packages/contracts` (Zod), lalu dipakai controller (validasi) dan web (form) |
| Dokumentasi | OpenAPI dihasilkan otomatis dari kontrak dan tersedia di `/api/docs` (dev) |

## 4. Pola use case (application layer)

Setiap aksi bisnis mengikuti urutan yang sama:

```ts
// apps/api/src/modules/purchasing/application/post-goods-receipt.ts
async execute(cmd: PostGoodsReceiptCommand, actor: Actor) {
  this.authz.require(actor, 'purchasing.goods_receipt.post', cmd.branchId); // 1. otorisasi
  return this.tx.run(async (trx) => {                                       // 2. satu transaksi
    const gr = await this.grRepo.getForUpdate(trx, cmd.id);                 // 3. muat + kunci
    gr.post(this.clock.now());                                              // 4. aturan domain
    await this.inventory.receive(trx, gr.toStockReceipt());                 // 5. facade modul lain
    await this.grRepo.save(trx, gr);                                        // 6. simpan
    await this.outbox.add(trx, new GoodsReceiptPosted(gr));                 // 7. event
    await this.audit.record(trx, actor, 'POST', gr);                        // 8. audit
    return gr;
  });
}
```

## 5. Frontend

- Struktur per fitur: `apps/web/src/features/<modul>/<fitur>/` (komponen, hooks, query keys).
- Halaman daftar dokumen memakai komponen bersama `DocumentListPage`. Detail memakai `DocumentDetailLayout` (header, status badge, tombol aksi sesuai status & permission, tab: Baris · Dokumen Terkait · Riwayat · Jurnal).
- Tombol aksi **disembunyikan** jika tidak punya permission, dan API **tetap** mengecek (UI bukan keamanan).
- Format angka: `Rp 1.250.000`, qty `1.250,5`, tanggal `08 Nov 2026`.
- Aksesibilitas: semua aksi bisa dengan keyboard, label form jelas, kontras AA.

## 6. Git & commit

| Aturan | Detail |
|---|---|
| Branch | `main` selalu bisa dijalankan. Fitur di `feat/<modul>-<fitur>`, perbaikan di `fix/...` |
| Commit | **Conventional Commits**: `feat(inventory): add stock transfer posting`, `fix(pos): ...`, `docs: ...`, `state(planning): ...` |
| Ukuran | Satu commit = satu perubahan logis. PR (meskipun sendirian) < 400 baris jika memungkinkan |
| Merge | Squash merge ke `main` dan pastikan CI hijau |
| Tag | Setiap akhir milestone: `v0.<milestone>.0` (M3 → `v0.3.0`) |
| Rahasia | `.env` tidak pernah di-commit. Sediakan `.env.example` |

## 7. Definition of Done (per fitur)

- [ ] Sesuai spek modul (status `Ready`) dan kriteria terimanya terpenuhi
- [ ] Unit test untuk aturan domain + integration test untuk use case posting
- [ ] Permission didefinisikan dan dicek di API
- [ ] Audit log dan event (jika berdampak stok/uang) tercatat
- [ ] Jurnal otomatis benar (jika ada dampak akuntansi) dan invarian lulus
- [ ] UI: status kosong, loading, error, dan validasi form
- [ ] Lint, typecheck, dan test hijau
- [ ] `CHANGELOG.md` dan `jurnal-kerja.md` diupdate, spek modul ditandai bagian yang sudah `Stable`

## 8. Definition of Ready (sebelum mulai fitur)

- [ ] Spek modul berstatus `Ready`: alur, status dokumen, aturan bisnis, dan dampak stok/akuntansi jelas
- [ ] Tidak ada pertanyaan terbuka yang memblokir
- [ ] Permission dan peran yang terlibat diketahui
- [ ] Contoh data/kasus tersedia (dari `docs/cases/` atau studi kasus)

## 9. Python (services/data)

- Dikelola dengan **uv** (`pyproject.toml`, `uv.lock`). Python 3.12.
- Format & lint: `ruff`. Tipe: `mypy` untuk modul simulator.
- Koneksi DB memakai role `analytics_ro`. Simulator memakai API dengan user khusus `simulator@smd.local`.
- Notebook tidak berisi logika penting. Logika dipindah ke modul `.py` lalu di-import.
