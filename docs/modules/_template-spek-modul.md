# Spek Modul: <Nama Modul>

**Kode:** `<kode>` · **Status:** Draft | Review | Ready | Stable · **Milestone:** M? · **Terakhir diupdate:** YYYY-MM-DD
**Kasus terkait:** [KASUS-xxx](../cases/...) · **ADR terkait:** ADR-xxx

> Satu paragraf: modul ini untuk apa, siapa penggunanya, dan masalah apa yang diselesaikan.

---

## 1. Scope
| Masuk v1 | Tidak masuk v1 |
|---|---|
| ... | ... |

## 2. Pengguna & permission
| Peran | Yang dilakukan | Permission |
|---|---|---|
| ... | ... | `<modul>.<resource>.<aksi>` |

## 3. Dokumen & status
Untuk setiap dokumen: diagram status (Mermaid `stateDiagram-v2`) + tabel transisi.

| Dari | Aksi | Ke | Siapa | Syarat | Dampak (stok / akuntansi / event) |
|---|---|---|---|---|---|

## 4. Aturan bisnis
Bernomor supaya bisa dirujuk di test dan commit (contoh `PUR-R03`).

| ID | Aturan | Contoh |
|---|---|---|
| XXX-R01 | ... | ... |

## 5. Data
Entitas dan kolom penting (pelengkap [06-model-data](../foundation/06-model-data.md)).

## 6. Integrasi dengan modul lain
| Arah | Modul | Mekanisme (facade/event) | Isi |
|---|---|---|---|

## 7. Event yang diterbitkan
| Event | Kapan | Payload `summary` |
|---|---|---|

## 8. Layar (UI)
Daftar layar + sketsa singkat (boleh tautan gambar/Figma).

## 9. Laporan
| Laporan | Pengguna | Filter | Kolom |
|---|---|---|---|

## 10. Kriteria terima (acceptance)
Format: *Diberikan … Ketika … Maka …*

## 11. Pertanyaan terbuka
| # | Pertanyaan | Pengaruh ke | Jawaban / keputusan | Tanggal |
|---|---|---|---|---|

## 12. Riwayat
| Tanggal | Perubahan |
|---|---|
