# Vantor ERP — materi portofolio

Isi siap salin ke admin portofolio (`/admin`), mengikuti urutan bagian di halaman project.
Gambar ada di `docs/portfolio/screenshots/`.

---

## Data kartu

| Isian | Nilai |
|---|---|
| Judul | Vantor ERP |
| Slug | `vantor-erp` |
| Kategori | Web app (tambahan: Dashboard) |
| Tech stack | Next.js · TypeScript · NestJS · Prisma · PostgreSQL · Tailwind CSS · TanStack Query · Zod · Python · dbt · Polars · React Three Fiber · Playwright · Turborepo · Docker |
| Gaya / pendekatan | Data-rich · Modern · Light · Responsive · Micro-interactions |
| Gambar sampul (4:5) | `00-cover-4x5.png` |
| Tampilan utama | `01-office-3d.png` |
| Live demo | — (belum ada; kosongkan, atau isi tautan video walkthrough bila sudah dibuat) |

**Ringkasan pendek (kartu / meta description, ±155 karakter):**
ERP modular untuk distributor: gudang, pembelian, penjualan grosir, kasir offline, pengiriman, akuntansi otomatis, hingga HRD & penggajian sesuai pajak Indonesia.

---

## Ringkasan

Vantor adalah ERP modular yang saya rancang dan bangun untuk perusahaan distributor skala UKM–menengah: perusahaan yang membeli dari pabrik, menyimpan di gudang, lalu menjual lewat toko retail (kasir) dan grosir (sales + pengiriman). Studi kasusnya adalah perusahaan fiktif PT Sumber Makmur Distribusi dengan satu gudang pusat dan tiga toko.

Prinsip utamanya: **satu transaksi, dicatat sekali, dipakai semua divisi.** Barang datang, terjual, dikirim, atau dibayar cukup dicatat di tempat kejadiannya; dampaknya ke stok, utang/piutang, dan jurnal akuntansi terjadi otomatis.

Project ini masih berjalan (v0.12, modul rekrutmen sedang dikerjakan). Arahnya kini menjadi kumpulan modul kerja yang bisa dinyalakan per perusahaan, tidak terkunci pada satu industri.

## Masalah

Distributor di Indonesia umumnya bekerja dengan alat yang terpisah-pisah: stok di Excel per gudang, kasir memakai aplikasi POS sendiri, order grosir masuk lewat WhatsApp, surat jalan ditulis tangan, dan akuntan menginput ulang semua transaksi di akhir bulan.

Akibatnya stok di sistem berbeda dengan stok fisik, order terlewat atau salah harga, piutang sulit ditagih karena bukti terima hilang, dan laporan keuangan terlambat 2–4 minggu. Akar masalahnya: setiap divisi punya "kebenarannya" sendiri, tanpa satu alur yang mengikat dokumen dari pembelian sampai pembayaran.

Tantangan desainnya ada dua. Pertama, sistem harus benar secara bisnis dan akuntansi, bukan sekadar formulir CRUD. Kedua, layar yang dipakai orang berbeda-beda (kasir yang harus cepat, sopir di HP dengan sinyal lemah, akuntan yang butuh laporan padat) tetap harus terasa sebagai satu produk.

## Solusi

Vantor menyatukan seluruh alur di satu database dengan dokumen bernomor dan status yang jelas (Draft → Disetujui → Selesai). Dokumen yang sudah diposting tidak bisa diedit atau dihapus, hanya dibatalkan dengan dokumen pembalik, sehingga jejak auditnya utuh.

- **Gudang:** stock ledger per lokasi dengan batch & tanggal kedaluwarsa, transfer gudang→toko, stock opname dengan penguncian, harga pokok rata-rata bergerak.
- **Pembelian:** permintaan → PO dengan approval → penerimaan parsial → tagihan pemasok dengan pencocokan tiga arah → retur.
- **Akuntansi:** jurnal dibuat otomatis dari setiap kejadian (pola transactional outbox), periode fiskal, utang, kas/bank, neraca saldo, laba rugi, dan neraca.
- **Penjualan grosir & piutang:** sales order dengan limit kredit, faktur, pelunasan (termasuk giro), retur, dan umur piutang.
- **Distribusi:** pick list, trip pengiriman, halaman sopir yang tetap berfungsi offline, bukti terima, COD, dan tutup trip dengan kas sopir.
- **Kasir (POS):** tetap bisa berjualan saat internet putus, lalu sinkron otomatis. Terhubung ke printer struk ESC/POS (WebUSB/WebSerial), timbangan, EDC, dan layar pelanggan; ada simulator perangkat untuk demo.
- **HRD & penggajian:** karyawan, jadwal & absensi dari HP, cuti & lembur, penggajian dengan PPh 21 metode TER, BPJS, THR per hari raya, bonus berbasis aturan, kasbon, slip gaji di HP berpin, hingga bukti potong 1721-A1 dan templat impor Coretax.
- **Analitik:** simulator bisnis 12 bulan, data mart dengan dbt, dasbor analitik, dan forecast permintaan yang menghasilkan usulan stok min/max.
- **Kantor 3D & Asisten AI:** visualisasi kantor 3D yang memutar ulang aktivitas sehari atau memantau langsung, serta asisten AI yang menjawab pertanyaan karyawan memakai data perusahaan sesuai izin aksesnya (penyedia model bisa diatur: Claude, Gemini, atau model lokal).

Antarmukanya memakai sistem desain Vantor sendiri: kanvas netral terang, aksen lime yang hemat, Inter untuk teks dan JetBrains Mono untuk nomor dokumen, angka tabular rata kanan. Kasir dan gudang dirancang keyboard-first dan scan-first.

## Fitur utama

- 13 modul dalam satu aplikasi, bisa dinyalakan/dimatikan per perusahaan
- Peran & izin granular (RBAC) dengan mesin approval dan kotak masuk persetujuan di HP
- Jurnal akuntansi otomatis yang selalu menunjuk ke dokumen sumbernya
- Kasir offline-first dengan integrasi perangkat keras lewat browser
- Halaman sopir offline dengan operasi idempoten
- Daftar harga per saluran & cabang dengan tanggal berlaku
- Impor/ekspor Excel & CSV lewat Data Hub
- Penggajian sesuai regulasi Indonesia (PPh 21 TER, BPJS, THR, 1721-A1, Coretax)
- Dasbor analitik dan forecast permintaan
- Kantor 3D (React Three Fiber) dengan mode replay dan live
- Asisten AI dengan tool-calling, dibatasi izin pengguna
- PWA responsif untuk kasir, sopir, dan karyawan

## Pendekatan teknis

Vantor dibangun sebagai **modular monolith** di monorepo pnpm + Turborepo. Web memakai Next.js (App Router) dengan TypeScript, Tailwind, shadcn/ui, dan TanStack Query/Table. API memakai NestJS dengan Prisma dan Zod; PostgreSQL dipisah menjadi satu schema per modul. Batas antar modul dijaga otomatis oleh dependency-cruiser di CI, sehingga modul hanya berkomunikasi lewat kontrak dan event.

Beberapa keputusan penting, masing-masing tercatat sebagai ADR (41 ADR):
- **Stock ledger + moving average** sebagai satu-satunya sumber kebenaran stok.
- **Transactional outbox** agar setiap kejadian bisnis menghasilkan jurnal tepat sekali, termasuk replay dan penanganan kejadian di periode yang sudah ditutup.
- **POS offline-first** dengan rentang nomor dokumen yang dipesan di muka dan sinkronisasi idempoten.
- **Lapisan driver perangkat** yang menyamakan printer, timbangan, dan EDC (asli maupun simulator).
- **Data platform Python** (uv, Polars, dbt) yang membaca dari role database khusus analitik, terpisah dari data operasional.
- **Data sensitif HR** (NIK, rekening, gaji) disegel dan dibuka terbatas sesuai izin.

Skala saat ini: ±104.000 baris TypeScript, ±10.000 baris Python, 163 model database, 29 migrasi, 24 rilis bertahap. Kualitas dijaga dengan unit & integration test terhadap PostgreSQL asli, 38 skenario E2E Playwright, dan CI GitHub Actions (typecheck, lint, cek batas modul, test). Seluruh stack bisa dijalankan dengan satu perintah Docker Compose.

**Cara kerja.** Saya berperan sebagai product owner dan arsitek: menulis spesifikasi per modul, memutuskan arsitektur lewat ADR, memvalidasi aturan bisnis dan pajak, serta menguji setiap rilis. Implementasi dikerjakan bersama AI coding agent (Claude Code) dalam alur kerja terstruktur, sehingga 24 rilis bisa diselesaikan dalam ±6 minggu tanpa mengorbankan dokumentasi dan pengujian.

## Keamanan demo

Semua data adalah simulasi: perusahaan, produk, pelanggan, dan ±50 karyawan dibuat dengan generator data palsu, tanpa data pribadi nyata. Data pribadi karyawan tetap diperlakukan sebagai data sensitif (disegel di database dan hanya dibuka untuk peran berizin). Jam simulasi hanya aktif di database demo dan tidak pernah di produksi. Kunci API penyedia AI disimpan terenkripsi.

## Hasil

Vantor menunjukkan bahwa ERP yang biasanya dikerjakan tim besar bisa dirancang dari nol dengan fondasi yang benar: alur dokumen tertutup dari beli sampai bayar, stok dan jurnal yang selalu cocok, serta pengalaman yang disesuaikan untuk kasir, sopir, gudang, akuntan, HR, dan manajemen.

Setiap milestone diakhiri demo yang bisa dijalankan, bukan sekadar "kode selesai". Pengembangan berikutnya: modul rekrutmen, lalu modul untuk IT support, aftersales, pemasaran, dan manajemen proyek, sehingga Vantor bisa dipakai di luar industri distribusi.

---

## Gambar & keterangan (urutan galeri)

| File | Keterangan |
|---|---|
| `00-cover-4x5.png` | Sampul kartu (4:5) |
| `01-office-3d.png` | Kantor 3D: aktivitas sehari diputar ulang dari data, tiap karakter = satu peran |
| `02-analytics-store.png` | Analitik toko: heatmap struk per jam × hari dan deteksi kasir anomali (skor z) |
| `03-accounting.png` | Laba rugi yang tersusun langsung dari jurnal otomatis |
| `04-inventory.png` | Stok per lokasi dengan harga pokok rata-rata bergerak |
| `05-hrd.png` | Dasbor HRD: kehadiran, pengajuan, dan hal yang perlu ditindak |
| `06-attendance.png` | Kehadiran harian per cabang dengan arus kedatangan |
| `07-store-report.png` | Laporan toko: penjualan per jam, per kasir, dan metode bayar |
| `08-delivery-trips.png` | Trip pengiriman: armada, sopir, drop, dan setoran |
| `09-purchase-orders.png` | Purchase order dengan approval dan status penerimaan |
| `10-receivables.png` | Piutang & penagihan dengan umur piutang |
| `11-analytics-finance.png` | Analitik piutang & arus kas |
| `12-modules.png` | Modul yang bisa dinyalakan/dimatikan per perusahaan |
| `13-employee-mobile.png` | Aplikasi karyawan di HP: sisa cuti, ketepatan waktu, pemberitahuan |

Gambar dibuat ulang dengan `node docs/portfolio/capture.mjs` (butuh `api-demo` + `web-demo`), lalu `node docs/portfolio/finalize.mjs`.
