# 08 — Keamanan & Hak Akses

**Status:** Review · **Versi:** 1.0 · **Tanggal:** 2026-11-08 · **Pemilik:** Security Engineer

> Bagaimana Sinergi ERP memastikan **orang yang tepat melakukan hal yang tepat di lokasi yang tepat**, dan bahwa setiap tindakan bisa dipertanggungjawabkan.

---

## 1. Model akses: RBAC + cakupan cabang

```
Izin efektif = Permission dari Role  ∩  Cakupan cabang/gudang user  ∩  Aturan approval
```

| Konsep | Contoh |
|---|---|
| **Permission** (`<modul>.<resource>.<aksi>`) | `purchasing.purchase_order.approve`, `pos.sale.discount_override`, `inventory.stock.view_cost` |
| **Role** = kumpulan permission | `PURCHASING_STAFF`, `CASHIER`, `WAREHOUSE_HEAD` |
| **Cakupan** | User kasir Toko Cibitung hanya melihat dan bertransaksi di `TK-CBT` |
| **Atribut tambahan** | Salesman hanya melihat pelanggan & SO miliknya (`owner_id`) |
| **Batas nilai** | Diskon maks. per role dan batas approval PO per role ([Studi Kasus §7](02-studi-kasus-perusahaan.md#7-kebijakan-bisnis)) |

Permission didefinisikan di kode (`public/permissions.ts` per modul) lalu disinkronkan ke DB saat start. Role dan assignment dikelola Admin IT lewat UI.

## 2. Pemisahan tugas (Segregation of Duties)

Aturan yang ditegakkan sistem, bukan sekadar kebiasaan:

| Konflik | Aturan |
|---|---|
| Pembuat = penyetuju | User yang membuat dokumen **tidak bisa** menyetujui dokumennya sendiri |
| Purchasing ↔ Penerimaan | Role pembuat PO tidak punya izin posting GR (default) |
| Kasir ↔ Penghitung setoran | Selisih shift diverifikasi oleh Kepala Toko atau Finance, bukan kasir sendiri |
| Input faktur ↔ Pembayaran | Pembuat supplier invoice berbeda dengan pemosting pembayaran (bisa dikonfigurasi) |
| Jurnal manual | Wajib approval Akuntan senior / Manajer Keuangan |

## 3. Autentikasi

| Aspek | Keputusan |
|---|---|
| Metode | Email/username + password. Kasir bisa memakai **PIN 6 digit** untuk ganti user cepat di terminal yang sudah login sebagai perangkat |
| Hash | Argon2id |
| Session | Session di server (tabel `core.sessions`), cookie `HttpOnly; Secure; SameSite=Lax`. Masa berlaku 12 jam (kasir: sesuai shift) |
| Proteksi | Rate limit login (5x/15 menit per akun + IP), kunci sementara, log login gagal |
| CSRF | Cookie SameSite + header token CSRF untuk request yang mengubah data |
| Approval sensitif | Override diskon/harga di kasir butuh **PIN atasan** di layar yang sama dan dicatat siapa yang memberi izin |
| Ke depan | 2FA (TOTP) untuk Direktur, Finance, dan Admin IT |

## 4. Ancaman utama & mitigasi (ringkas, STRIDE)

| Ancaman | Contoh di ERP ini | Mitigasi |
|---|---|---|
| **Spoofing** | Kasir memakai akun orang lain | PIN per orang, sesi per terminal, audit login |
| **Tampering** | Mengubah faktur yang sudah diposting | Dokumen posted tidak bisa diubah (dicek di domain + DB), koreksi wajib lewat dokumen pembalik |
| **Repudiation** | "Bukan saya yang approve" | Audit log append-only: aktor, waktu, IP, sebelum/sesudah |
| **Information disclosure** | Kasir melihat harga pokok & margin | Permission `inventory.stock.view_cost`, kolom difilter di API (bukan hanya disembunyikan di UI) |
| **Denial of service** | Simulator/skrip membanjiri API | Rate limit per user/token, batas ukuran halaman (maks. 200) |
| **Elevation of privilege** | Mengakses data cabang lain dengan mengganti ID di URL | Setiap query di-scope `company_id` + cabang yang diizinkan (guard terpusat, dites) |
| **Injection** | SQL injection di filter laporan | Prisma/parameterized query, whitelist kolom sort/filter, validasi Zod di semua input |
| **Fraud internal** | Retur fiktif, diskon berlebih, selisih kas berulang | Batas wewenang, approval, laporan pengecualian (exception report) di dashboard |

## 5. Data & rahasia

- Rahasia (DB URL, session secret) hanya di environment variable. Dev memakai `.env` (di-ignore Git).
- Foto bukti terima dan lampiran disimpan di storage lokal (dev) atau object storage (prod) dengan URL bertanda tangan.
- Data pribadi minimal: nama, telepon, alamat pelanggan/karyawan. Tidak menyimpan KTP/NPWP pribadi di v1 (NPWP perusahaan pelanggan boleh, untuk faktur pajak di masa depan). Perhatikan UU PDP saat dipakai perusahaan nyata.
- Backup harian (prod) dan uji restore setiap bulan.
- Data dummy memakai nama dan alamat **sintetis** (Faker `id_ID`), bukan data nyata.

## 6. Audit log

| Dicatat | Contoh |
|---|---|
| Login/logout/gagal login | `AUTH_LOGIN_FAILED` user, IP |
| Perubahan master data | Harga jual diubah dari 12.000 ke 12.500 |
| Perubahan status dokumen | PO-0012: PENDING_APPROVAL → APPROVED oleh Direktur |
| Override | Diskon 15% di POS-xxxx disetujui Kepala Toko |
| Perubahan role/permission | Admin IT menambahkan role APPROVER ke user X |

Audit log **tidak bisa diubah atau dihapus lewat aplikasi**, karena role DB aplikasi hanya punya izin INSERT/SELECT pada tabel ini.

## 7. Checklist keamanan per fitur

- [ ] Permission baru didaftarkan dan dicek di controller/use case
- [ ] Query di-scope ke `company_id` dan cabang yang diizinkan
- [ ] Input divalidasi dengan Zod. Tidak ada SQL string concat
- [ ] Aturan SoD dipertimbangkan (pembuat ≠ penyetuju)
- [ ] Field sensitif (harga pokok, margin) difilter sesuai permission
- [ ] Ada test otorisasi negatif (user tanpa izin mendapat 403, cabang lain mendapat 404)
