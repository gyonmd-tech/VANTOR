# 11 — AI Office 3D (Konsep)

**Status:** Draft · **Versi:** 0.1 · **Tanggal:** 2026-11-08 · **Pemilik:** Product Manager + Architect · **Milestone:** M9

> AI Office 3D adalah **"kembaran digital"** PT Sumber Makmur Distribusi: kantor, gudang, toko, dan armada dalam bentuk 3D yang bergerak mengikuti data ERP sungguhan. Asisten AI di dalamnya bisa menjelaskan "apa yang sedang terjadi" dan menjawab pertanyaan bisnis. Tujuannya adalah **showcase**: memperlihatkan seperti apa perusahaan yang sudah berjalan dengan sistem ini.

---

## 1. Kenapa ada di M9 (paling akhir)?

Office 3D hanya meyakinkan kalau data di belakangnya **nyata dan konsisten**. Karena itu ia bergantung pada:
- M1–M7: semua alur menghasilkan event
- M8: simulator (data 12 bulan) dan data mart KPI

Membangunnya lebih awal akan menghasilkan animasi tanpa makna. Sambil menunggu, kamu bisa membuat **prototipe visual statis** (layout ruangan, aset 3D) kapan saja karena tidak bergantung pada backend. Catat idenya di [parking lot](../living/parking-lot.md).

## 2. Denah & zona

```mermaid
flowchart LR
    subgraph Kantor_Pusat[Kantor Pusat]
        R1[Ruang Direktur<br/>layar KPI]
        R2[Meja Purchasing]
        R3[Meja Admin Sales]
        R4[Ruang Finance]
    end
    subgraph DC[Gudang Pusat]
        G1[Dock penerimaan]
        G2[Rak A–F<br/>tinggi tumpukan = stok]
        G3[Area staging/picking]
        G4[Halaman armada<br/>truk]
    end
    subgraph Toko[3 Toko]
        T1[Konter kasir<br/>antrean pembeli]
        T2[Rak display]
    end
    Kantor_Pusat --- DC --- Toko
```

| Zona | Visual yang digerakkan data |
|---|---|
| Ruang Direktur | Dinding layar: omzet hari ini, margin, piutang jatuh tempo (dari mart) |
| Meja Purchasing | Tumpukan kertas = PO yang menunggu approval. Lampu merah jika ada stok kritis |
| Dock penerimaan | Truk pabrik datang saat ada GR. Kotak masuk ke rak |
| Rak gudang | Tinggi tumpukan per zona = stok. Warna oranye = mendekati kedaluwarsa |
| Halaman armada | Truk keluar saat `DeliveryDeparted`, kembali saat trip selesai |
| Konter kasir | Jumlah avatar antre = transaksi per jam (replay). Uang koin "terbang" saat tutup shift |
| Ruang Finance | Grafik umur piutang di papan tulis |

## 3. Dua mode

| Mode | Sumber data | Kegunaan |
|---|---|---|
| **Live** | SSE event dari API (`/api/v1/events/stream`) + polling KPI | Melihat sistem saat dipakai atau saat simulator berjalan |
| **Replay** | Data historis (mart + stock movements) diputar ulang dengan kecepatan ×60 s/d ×3600 | Demo: "lihat satu hari menjelang Lebaran dalam 2 menit" |

## 4. Asisten AI di dalam kantor

| Kemampuan | Cara kerja |
|---|---|
| Narator | Meringkas kejadian penting periode tertentu dalam bahasa natural ("Hari ini 3 PO besar disetujui, stok minyak goreng kritis di Toko Tambun") |
| Tanya jawab | User bertanya ("pelanggan mana yang paling telat bayar bulan ini?"), lalu LLM memanggil **tools** read-only (endpoint KPI/mart yang dikurasi). Tidak ada akses SQL bebas |
| Avatar karyawan | Setiap peran adalah agen kecil yang "bekerja" di mejanya. Klik avatar untuk melihat antrean kerjanya (inbox approval, pick list) |

LLM: model Claude terbaru lewat Anthropic API, dengan pola *tool use*. Prinsip keamanannya: asisten hanya bisa **membaca** data agregat sesuai permission user yang membuka Office 3D, dan aksi tulis tidak diizinkan di v1.

## 5. Teknologi

| Kebutuhan | Pilihan |
|---|---|
| Render 3D | React Three Fiber + drei (komponen siap pakai), postprocessing ringan |
| Aset | Low-poly (format glTF/GLB), dari aset berlisensi bebas atau dibuat sendiri (Blender) |
| State | Zustand (state scene) dan TanStack Query (data KPI) |
| Event | EventSource (SSE) ke API |
| Aplikasi | `apps/office-3d` (Next.js terpisah atau route `/office` di web, diputuskan lewat ADR saat M9) |
| Performa target | 60 fps di laptop menengah, instancing untuk rak/kotak, LOD untuk avatar |

## 6. Kontrak data yang harus disiapkan sejak awal

Supaya M9 tidak memaksa mengubah modul lama, **setiap event domain sejak M1** wajib berisi:

```json
{
  "id": "uuid",
  "type": "DeliveryDeparted",
  "occurredAt": "2026-03-28T08:05:00+07:00",
  "companyId": "...",
  "branchId": "DC-CKR",
  "actor": { "userId": "...", "role": "DRIVER" },
  "aggregate": { "type": "DeliveryOrder", "id": "...", "documentNo": "DO/DC-CKR/2026/03/00412" },
  "summary": { "amount": "12500000.00", "qtyLines": 8 },
  "correlationId": "..."
}
```

`branchId`, `actor.role`, dan `summary` adalah yang dibutuhkan Office 3D untuk menentukan **di mana** animasi terjadi, **siapa** yang bergerak, dan **seberapa besar** kejadiannya.

## 7. Pertanyaan terbuka (untuk M9)

- Gaya visual: low-poly kartun atau semi-realistis?
- Apakah Office 3D juga untuk user operasional (navigasi ke modul dengan klik ruangan) atau murni showcase?
- Apakah perlu suara/narasi audio untuk demo?
