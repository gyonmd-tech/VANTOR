# Architecture Decision Records (ADR)

ADR mencatat **keputusan struktural yang sulit diubah**, beserta alasan dan alternatifnya. ADR yang sudah `Accepted` **tidak diedit**. Kalau keputusan berubah, tulis ADR baru dengan status `Supersedes ADR-NNN`.

| ADR | Judul | Status |
|---|---|---|
| [001](001-modular-monolith.md) | Modular monolith dengan NestJS | Accepted |
| [002](002-monorepo-typescript-python.md) | Monorepo TypeScript (Next.js + NestJS) + Python untuk data | Accepted |
| [003](003-postgres-schema-per-module-prisma.md) | PostgreSQL, satu schema per modul, Prisma | Accepted |
| [004](004-stock-ledger-moving-average.md) | Stock ledger append-only + moving average + facade sinkron | Accepted |
| [005](005-transactional-outbox.md) | Transactional outbox untuk event lintas modul | Accepted |
| [006](006-pos-online-first.md) | POS online-only di v1 | Accepted |
| [007](007-data-platform-simulator-dbt.md) | Simulator lewat API + dbt read-only untuk analitik | Accepted |
| [008](008-rename-to-vantor.md) | Nama produk menjadi Vantor | Accepted |
| [009](009-admin-area-settings-system.md) | Area Administrasi, pengaturan, analitik sistem | Accepted |
| [010](010-approval-engine-document-numbering.md) | Mesin approval generik & penomoran tanpa celah | Accepted |
| [011](011-data-hub-import-export.md) | Data Hub: impor pratinjau → simpan, importer per modul | Accepted |
| [012](012-effective-dated-price-lists.md) | Daftar harga bertanggal berlaku & resolusi harga | Accepted |
| [013](013-negative-stock-and-batch-scope.md) | Stok minus per jenis gudang; batch hanya di gudang pusat | Accepted |
| [014](014-stock-count-locking-and-approval-posting.md) | Kunci opname per rak; posting stok lewat event approval | Accepted |

ADR-001..007 diterima pemilik project pada 2026-11-08 (ditulis dengan codename lama "Sinergi", lihat ADR-008).

## Template

```markdown
# ADR-NNN: <Judul>

**Status:** Proposed | Accepted | Superseded by ADR-NNN
**Date:** YYYY-MM-DD
**Feature:** <feature-slug>
**Author:** 10x-Team (Architect + Staff Engineer)

## Context
## Decision
## Alternatives Considered
| Alternative | Pros | Cons | Why Not |
## Consequences
### Positive
### Negative
### Risks
## Dependencies
```
| [015](015-purchase-pricing-discounts-bonus-vat.md) | Harga beli: diskon bertingkat, bonus, PPN terhadap harga pokok | Proposed |
| [016](016-goods-receipt-tolerance-and-three-way-match.md) | Penerimaan dengan toleransi & karantina; 3-way match tagihan | Proposed |
| [022](022-picking-staging-and-trips.md) | Pick list dengan STAGING, ganti batch, dan trip multi-dokumen | Accepted |
| [023](023-driver-offline-idempotent-ops.md) | Aksi sopir offline yang idempoten | Accepted |
| [024](024-driver-cash-advance-expense-settlement.md) | Kas Sopir — uang jalan, tagihan, biaya, dan Tutup trip | Accepted |
| [025](025-pos-offline-first-terminal.md) | Terminal POS offline-first (menggantikan ADR-006) | Accepted |
| [026](026-pos-payments-clearing-and-session-journal.md) | Pembayaran kasir lewat akun perantara & jurnal ringkas per sesi laci | Accepted |
| [027](027-pos-device-driver-layer.md) | Lapisan driver perangkat kasir dengan simulator | Accepted |
| [028](028-pos-offline-pack-number-ranges-sync.md) | Paket offline, jatah nomor, dan sinkron register POS | Accepted |
| [029](029-pos-devices-receiptdoc-display-controls.md) | Perangkat kasir — profil, ReceiptDoc/ESC-POS, layar pelanggan, barcode timbang, void & kontrol | Accepted |
| [030](030-simulation-clock-and-simulator.md) | Jam simulasi di API dan simulator bisnis lewat API | Accepted |
| [031](031-analytics-dbt-forecast-proposals.md) | Schema analitik dari dbt, modul API baca-saja, forecast → usulan min/max | Accepted |
| [032](032-workspaces.md) | Ruang kerja — pengelompokan menu per pekerjaan, dipilih setelah masuk | Accepted |
| [033](033-office-3d.md) | Kantor 3D — R3F di apps/web, tata letak sebagai data, satu pemutar event | Accepted |
| [034](034-live-event-stream-sse.md) | Aliran event Live (SSE) dari outbox | Accepted |
| [035](035-assistant.md) | Asisten AI — penyedia bebas, registri tool per modul, berjalan sebagai penanya | Accepted |
| [036](036-design-system-tokens-and-shell.md) | Token dari design system Vantor, shell mengambang, satu komponen percakapan | Accepted |
| [037](037-company-modules.md) | Modul bisa dinyalakan/dimatikan per perusahaan — izin efektif = izin peran ∩ modul aktif | Accepted |
| [038](038-hr-module.md) | Modul HRD — karyawan terpisah dari akun, kehadiran dari event mentah, saldo cuti buku besar | Accepted |
| [039](039-hrd-absensi-frontend-first.md) | Dua modul HRD & Absensi; frontend dulu dengan lapisan data contoh | Accepted |
| [040](040-hr-sensitive-data.md) | Data sensitif HRD — tabel terpisah terenkripsi, peran HR dari kode peran, setiap pembukaan tercatat | Accepted |
| [041](041-payroll-module.md) | Modul Penggajian — skema `payroll`, mesin hitung murni `payroll-core`, tabel tarif bertanggal, posting & approval lewat facade | Accepted |
