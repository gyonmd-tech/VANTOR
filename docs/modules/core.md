# Spek Modul: Core Platform

**Kode:** `core` · **Status:** Stable (M0, M1a, M1b) · **Milestone:** M0–M1b · **Terakhir diupdate:** 2026-11-09
**ADR terkait:** ADR-001, ADR-003, ADR-005

> Fondasi bersama semua modul: identitas & akses, struktur organisasi, master data, harga, approval, penomoran dokumen, audit, notifikasi, dan antrean event. Modul ini **tidak** punya logika bisnis transaksi, tapi semua transaksi bergantung padanya.

---

## 1. Scope
| Masuk v1 | Tidak masuk v1 |
|---|---|
| Login/logout, ganti password, PIN kasir, session | SSO, 2FA |
| User, role, permission, cakupan cabang/gudang | Delegasi wewenang sementara |
| Perusahaan, cabang, gudang, lokasi rak | Multi-company UI |
| Produk, kategori, merek, satuan & konversi, barcode | Varian produk (warna/ukuran) |
| Partner (supplier/pelanggan) + profil | Kontak bertingkat, CRM |
| Price list + item, aturan harga minimum qty | Harga per wilayah |
| Karyawan dasar, armada | HR |
| Approval engine (aturan, inbox, riwayat) | Approval paralel bersyarat kompleks |
| Penomoran dokumen konfigurabel | |
| Audit log, notifikasi in-app, outbox & halaman antrean event | Email/WhatsApp notifikasi |
| Import master dari CSV/Excel | Sinkronisasi dari sistem lain |

## 3. Approval engine (ringkas)

```mermaid
stateDiagram-v2
    [*] --> PENDING: dokumen diajukan & aturan cocok
    PENDING --> APPROVED: semua level setuju
    PENDING --> REJECTED: salah satu level menolak
    PENDING --> CANCELLED: pengaju menarik
    APPROVED --> [*]
    REJECTED --> [*]
```

## 4. Aturan bisnis
| ID | Aturan |
|---|---|
| CORE-R01 | Kode produk, barcode, dan kode partner unik per perusahaan |
| CORE-R02 | Satuan dasar produk tidak bisa diubah setelah ada pergerakan stok |
| CORE-R03 | Konversi satuan harus bilangan positif. Satuan dasar punya faktor = 1 |
| CORE-R04 | Aturan approval dievaluasi berurutan per level. Pengaju tidak boleh menjadi approver dokumennya sendiri |
| CORE-R05 | Nomor dokumen diberikan saat diajukan, berurutan tanpa celah per (jenis, cabang, periode) |
| CORE-R06 | Master yang sudah dipakai transaksi tidak bisa dihapus, hanya dinonaktifkan |
| CORE-R07 | Perubahan harga jual tercatat di audit dengan tanggal berlaku |

## 11. Pertanyaan terbuka
| # | Pertanyaan | Pengaruh ke | Jawaban / keputusan | Tanggal |
|---|---|---|---|---|
| 1 | Apakah harga grosir berbeda per cabang/toko? | Struktur price list | **Ya.** Harga berbeda antara retail/grosir **dan** antar cabang. Program dibuat dulu; data harga dummy dari seed, data asli menyusul lewat impor | 2026-11-09 |
| 2 | Apakah satu pelanggan bisa punya beberapa alamat kirim? | Partner, DO | **Ya**, setiap pelanggan bisa punya lebih dari satu alamat | 2026-11-09 |
| 3 | Approval lewat HP (link/notifikasi) dibutuhkan di v1? | Notifikasi | **Boleh, selama tidak menyulitkan** → inbox approval web yang ramah HP; tanpa integrasi WhatsApp di v1 | 2026-11-09 |

## 12. Ide pemilik untuk M1 (2026-11-09)
Halaman **Administrasi** sebagai satu tempat untuk: master data, pengaturan, analitik sistem, fitur dasar besar, dan **pengolahan data (impor/ekspor)**. Sedang di-brainstorm, lihat `.10x/specs/` setelah disetujui.
