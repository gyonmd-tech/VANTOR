# Spec: M1a — Fondasi Administrasi

**Tanggal:** 2026-11-09 · **Status:** Disetujui pemilik (pemecahan M1 → M1a/M1b, 2026-11-09) · **Feature slug:** `m1a-admin-foundation`
**Sumber:** jawaban pertanyaan terbuka & ide pemilik di `docs/modules/core.md` §11–12.

## Tujuan
Satu **area Administrasi** (`/admin`) tempat admin & manajer mengatur perusahaan: struktur organisasi, pengguna & peran, pengaturan, penomoran dokumen, aturan approval, dan **analitik sistem**, ditambah **kotak masuk approval yang ramah HP** untuk semua penyetuju.

M1b (berikutnya): master data lengkap, daftar harga per saluran & cabang, pelanggan dengan banyak alamat, **Data Hub** impor/ekspor, data dummy.

## Scope M1a
| # | Fitur | Isi | Pengguna |
|---|---|---|---|
| A1 | Shell Administrasi | Route `/admin` dengan menu seksi; link "Administrasi" di app hanya untuk yang punya izin admin | Admin, manajer |
| A2 | Organisasi | Cabang (kantor/gudang/toko), gudang per cabang, lokasi rak per gudang (STORAGE, DISPLAY, STAGING, QUARANTINE) | Admin IT |
| A3 | Pengguna | Daftar/cari, tambah, ubah (nama, aktif, peran, akses cabang), reset password, cabut sesi otomatis saat dinonaktifkan/di-reset | Admin IT |
| A4 | Peran & izin | Daftar peran + jumlah user, buat peran, matriks izin per modul; peran ADMIN terkunci (selalu semua izin) | Admin IT |
| A5 | Akun saya | Ganti password sendiri (verifikasi password lama, sesi lain dicabut) | Semua |
| A6 | Pengaturan | Profil perusahaan (nama legal, NPWP, alamat, telepon, email), pajak (tarif PPN, harga termasuk PPN atau tidak) | Admin, Finance |
| A7 | Penomoran dokumen | Format per jenis dokumen (`{TYPE}/{BRANCH}/{YYYY}/{MM}/{SEQ:5}`), periode reset (bulanan/tahunan/tidak), pratinjau nomor berikutnya; layanan nomor tanpa celah untuk modul lain | Admin |
| A8 | Mesin approval | Aturan per jenis dokumen (nilai minimum, cabang, level, peran penyetuju); layanan `submit/decide/cancel` untuk modul lain; event `ApprovalApproved/Rejected` via outbox; uji aturan (simulasi) dari admin | Admin, semua modul |
| A9 | Inbox approval | Halaman `/approvals` ramah HP: daftar menunggu saya, detail ringkas, Setujui/Tolak + catatan; badge jumlah di header | Penyetuju |
| A10 | Analitik sistem | Ringkasan: antrean event (pending/gagal/proses 24 jam), user aktif & sesi, login berhasil/gagal 7 hari, ukuran DB & jumlah baris per tabel; daftar event gagal + tombol ulangi; audit log dengan filter; daftar sesi + cabut | Admin IT |
| A11 | Hutang teknis | TD-5 pembersihan sesi kedaluwarsa terjadwal | — |

## Di luar M1a
Master data selain produk & organisasi, daftar harga, alamat pelanggan, impor/ekspor (M1b) · notifikasi email/WA · 2FA · delegasi approval · approval paralel.

## Aturan bisnis baru
| ID | Aturan |
|---|---|
| CORE-R08 | Kode cabang unik per perusahaan; kode gudang unik per perusahaan; kode lokasi unik per gudang |
| CORE-R09 | User tidak bisa menonaktifkan dirinya sendiri atau mencabut peran ADMIN miliknya sendiri |
| CORE-R10 | Menonaktifkan user / reset password mencabut semua sesinya |
| CORE-R11 | Peran ADMIN tidak bisa diubah izinnya atau dihapus; peran yang masih dipakai user tidak bisa dihapus |
| CORE-R12 | Nomor dokumen diambil di dalam transaksi dokumen (rollback = nomor tidak terpakai) → tanpa celah |
| CORE-R13 | Approval: langkah dibentuk dari aturan yang cocok (jenis dokumen, nilai ≥ minimum, cabang), diurutkan per level; satu level = satu langkah |
| CORE-R14 | Penyetuju harus punya peran langkah tsb **dan** akses ke cabang dokumen; pengaju tidak boleh menyetujui (CORE-R04) |
| CORE-R15 | Tidak ada aturan yang cocok → dokumen langsung disetujui (status `AUTO_APPROVED`, tetap tercatat) |
| CORE-R16 | Event gagal bisa diulang manual oleh admin; percobaan dan siapa yang mengulang tercatat di audit |

## Kriteria terima (ringkas)
- Diberikan aturan PO: level 1 Manajer Operasional (≥ 0), level 2 Direktur (≥ Rp 50 jt); **ketika** diajukan PO Rp 60 jt **maka** terbentuk 2 langkah; setelah keduanya setuju, event `core.ApprovalApproved` terbit.
- Pengaju yang juga Manajer Operasional **tidak bisa** menyetujui pengajuannya sendiri (403).
- Dua transaksi bersamaan meminta nomor PO cabang yang sama **mendapat nomor berurutan berbeda**; transaksi yang gagal tidak membuat celah.
- Admin menonaktifkan user → user tsb langsung keluar (request berikutnya 401).
- Halaman `/approvals` bisa dipakai di layar 375 px tanpa scroll horizontal.
