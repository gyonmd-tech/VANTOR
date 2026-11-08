# 05 — Arsitektur Sistem

**Status:** Review · **Versi:** 1.0 · **Tanggal:** 2026-11-08 · **Pemilik:** Principal Architect

> Sinergi ERP dibangun sebagai **modular monolith**: satu aplikasi API (NestJS) dengan batas modul yang tegas, satu database PostgreSQL dengan **satu schema per modul**, satu web app Next.js, dan layanan Python terpisah untuk data. Keputusan lengkapnya ada di ADR-001 s/d ADR-007 (`.10x/adrs/`).

---

## 1. Gambaran besar

```mermaid
flowchart LR
    subgraph Client
        WEB[Next.js Web App<br/>back-office · /pos · /driver]
        O3D[AI Office 3D<br/>React Three Fiber]
    end
    subgraph Backend
        API[NestJS API<br/>modular monolith]
        WRK[Outbox Worker<br/>dalam proses API]
    end
    subgraph Data
        PG[(PostgreSQL<br/>schema per modul)]
        AN[(schema analytics<br/>dbt marts)]
    end
    subgraph Python
        SIM[Simulator<br/>data dummy]
        PIPE[dbt + Polars<br/>pipeline & forecast]
        NB[Jupyter]
    end
    WEB -- REST/JSON + cookie --> API
    O3D -- REST + SSE events --> API
    API --> PG
    WRK --> PG
    SIM -- REST API<br/>lewat aturan bisnis --> API
    PIPE -- read-only role --> PG
    PIPE --> AN
    NB --> AN
    O3D -- KPI --> AN
```

## 2. Kenapa modular monolith?

| Pilihan | Cocok untuk Sinergi? |
|---|---|
| **Modular monolith** ✅ | Satu deploy, transaksi database tunggal untuk dokumen + stok, mudah di-debug sendirian, dan batas modul tetap tegas |
| Microservices | Terlalu mahal untuk tim 1 orang: transaksi terdistribusi, banyak deploy, dan observability yang rumit |
| Next.js full-stack saja | Cepat di awal, tapi logika bisnis bercampur dengan UI. API sulit dipakai Python/aplikasi sopir dan sulit dipisah nanti |

Monolith ini tetap bisa dipecah nanti: modul hanya bicara lewat **interface publik** dan **event**, sehingga satu modul bisa dikeluarkan menjadi service sendiri tanpa menulis ulang.

## 3. Struktur repository (monorepo)

```
sinergi-erp/
├── apps/
│   ├── web/                 # Next.js — back-office, /pos (kasir), /driver (sopir)
│   ├── api/                 # NestJS — semua logika bisnis
│   └── office-3d/           # React Three Fiber — AI Office (M9)
├── packages/
│   ├── contracts/           # Zod schema + tipe DTO dipakai web & api (satu sumber kebenaran)
│   ├── ui/                  # Komponen shadcn/ui bersama + design tokens
│   ├── domain-kit/          # Money, Quantity, UoM, DocumentNumber, Result (tanpa framework)
│   └── config/              # eslint, tsconfig, prettier bersama
├── services/
│   └── data/                # Python (uv): simulator, dbt project, notebooks, forecast
├── infra/
│   ├── docker-compose.yml   # postgres, (pgadmin), mailpit
│   └── db/init/             # script inisialisasi role & schema
├── docs/                    # dokumentasi (lihat README)
└── .10x/                    # memori tim
```

## 4. Anatomi satu modul di API

Setiap modul di `apps/api/src/modules/<modul>/` punya struktur yang sama:

```
inventory/
├── inventory.module.ts       # registrasi NestJS
├── public/                   # ⬅ SATU-SATUNYA yang boleh di-import modul lain
│   ├── inventory.facade.ts   #   method sinkron: reserveStock(), getAvailable()
│   └── events.ts             #   tipe event yang diterbitkan: StockMoved, ...
├── domain/                   # aturan bisnis murni (tanpa NestJS/Prisma) — mudah dites
│   ├── stock-ledger.ts
│   └── moving-average.ts
├── application/              # use case: PostGoodsReceipt, TransferStock (orkestrasi + transaksi)
├── infrastructure/           # repository Prisma, query laporan (raw SQL)
└── http/                     # controller REST + mapping DTO dari packages/contracts
```

**Aturan dependensi** (dicek otomatis oleh lint `eslint-plugin-boundaries` atau `dependency-cruiser`):

```mermaid
flowchart LR
    http --> application --> domain
    application --> infrastructure
    infrastructure --> domain
    OTHER[modul lain] -->|hanya| public
    public --> application
```

- `domain/` tidak boleh meng-import apa pun dari luar modul selain `packages/domain-kit`.
- Modul A **tidak boleh** meng-import file di luar `public/` milik modul B.
- Modul A **tidak boleh** membaca tabel di schema modul B. Lewat facade atau event saja (laporan lintas modul dikerjakan di schema `analytics`).

## 5. Komunikasi antar modul

| Kebutuhan | Mekanisme | Contoh |
|---|---|---|
| Butuh jawaban sekarang, harus konsisten | **Facade sinkron dalam transaksi yang sama** | Purchasing memposting GR lalu memanggil `inventory.receive()`, semuanya dalam satu transaksi DB |
| Efek samping yang boleh menyusul beberapa detik | **Domain event lewat Transactional Outbox** | GR diposting → event `GoodsReceiptPosted` → Accounting membuat jurnal |
| Notifikasi ke UI / 3D Office | Event yang sama, diteruskan lewat **SSE** | `DeliveryDeparted` → truk bergerak di Office 3D |

### Transactional Outbox

```mermaid
sequenceDiagram
    participant UC as Use Case (Purchasing)
    participant DB as PostgreSQL
    participant W as Outbox Worker
    participant ACC as Accounting Handler
    UC->>DB: BEGIN
    UC->>DB: insert goods_receipt, update stock_ledger
    UC->>DB: insert core.outbox_event (GoodsReceiptPosted)
    UC->>DB: COMMIT
    loop tiap 1 detik (SELECT ... FOR UPDATE SKIP LOCKED)
        W->>DB: ambil event PENDING
        W->>ACC: handle(event)
        ACC->>DB: insert journal (idempotent: unique source_event_id)
        W->>DB: tandai PROCESSED (atau retry dengan backoff → FAILED)
    end
```

- Event dan dokumen ditulis dalam **satu transaksi**, jadi event tidak mungkin hilang atau terkirim padahal dokumennya gagal tersimpan.
- Handler wajib **idempoten** (constraint unik `source_event_id`), sehingga aman diulang.
- Event yang gagal 5 kali masuk status `FAILED` dan tampil di halaman **Admin → Antrean Event** untuk diulang manual. Tutup periode diblokir selama masih ada event gagal.
- v1 tanpa Redis/Kafka: worker memakai tabel PostgreSQL. Ini cukup untuk ribuan event per menit.

## 6. Database

| Keputusan | Detail |
|---|---|
| Engine | PostgreSQL 17+ |
| Schema per modul | `core`, `inventory`, `purchasing`, `sales`, `pos`, `distribution`, `accounting`, `analytics` |
| ORM | Prisma (multi-file schema, `multiSchema`). Raw SQL untuk laporan berat |
| Uang | `numeric(18,2)`. Di TypeScript memakai `Money` (decimal.js), **tidak pernah** `number` float |
| Qty | `numeric(18,4)` disimpan dalam **satuan dasar** produk. Satuan transaksi dan faktor konversinya disimpan juga |
| Waktu | `timestamptz` (UTC). Tanggal bisnis (`document_date`) memakai `date`. Zona tampilan `Asia/Jakarta` |
| ID | UUID v7 (urut waktu, aman diekspos) dan nomor dokumen manusia terpisah |
| Multi-company | Setiap tabel transaksi punya `company_id` sejak awal walaupun UI masih satu perusahaan |
| Role DB | `app_rw` untuk API, `analytics_ro` (read-only) untuk Python |

Detail entitas ada di [06-model-data](06-model-data.md).

## 7. Frontend (Next.js)

| Area | Route | Karakter |
|---|---|---|
| Back-office | `/(app)/...` | Tabel padat, filter, form panjang, approval inbox |
| Kasir | `/pos` | Layar penuh, keyboard-first, fokus selalu di input scan, hotkey F1–F12 |
| Sopir | `/driver` | Mobile-first, tombol besar, upload foto bukti terima |

- **Server Components** untuk halaman daftar/detail (fetch ke API dengan meneruskan cookie). **Client Components** + TanStack Query untuk form interaktif dan POS.
- Form: `react-hook-form` + resolver Zod dari `packages/contracts`, sehingga validasi di web dan API **sama persis**.
- UI kit: Tailwind + shadcn/ui, tabel dengan TanStack Table.
- Next.js **tidak** berisi logika bisnis. Ia hanya lapisan tampilan dan BFF tipis.

## 8. Alur data ke Python

```mermaid
flowchart LR
    OLTP[(schema modul<br/>OLTP)] -->|dbt run<br/>role read-only| STG[analytics.stg_*]
    STG --> MART[analytics.mart_*<br/>sales_daily, stock_aging, ar_aging]
    MART --> DASH[Dashboard web]
    MART --> FC[Forecast Python<br/>permintaan per SKU]
    FC -->|POST /purchasing/reorder-suggestions| API[(API)]
    MART --> O3D[AI Office 3D]
```

Python **tidak menulis langsung** ke tabel transaksi. Kalau hasil analisis perlu masuk ke sistem (contoh: saran reorder), hasilnya dikirim lewat API supaya tetap melewati aturan bisnis.

## 9. Lingkungan & deployment

| Lingkungan | Isi | Kapan |
|---|---|---|
| Lokal | `docker compose up` (Postgres + Mailpit), `pnpm dev` (web + api), `uv run` (Python) | M0 |
| Demo/Staging | 1 VPS + Docker Compose (Caddy sebagai reverse proxy + HTTPS) | M7 |
| Produksi (perusahaan nyata) | VPS/cloud, Postgres managed atau backup harian ke object storage | Saat diadopsi |

CI (GitHub Actions): lint → typecheck → unit test → build → integration test (Postgres service). Detail ada di `.10x/decisions/devops/` saat fase delivery.

## 10. Kualitas lintas fungsi

| Aspek | Keputusan |
|---|---|
| Error | Format error API seragam (RFC 9457 Problem Details) dengan kode error bisnis, contoh `INV_INSUFFICIENT_STOCK` |
| Logging | Pino (JSON), setiap request punya `requestId`, dan setiap event punya `correlationId` |
| Audit | Tabel `core.audit_log` diisi otomatis oleh interceptor + perubahan status dokumen |
| Konkurensi | Optimistic locking (`version`) di dokumen. Stok memakai row lock per (produk, lokasi, batch) saat posting |
| Idempotensi | Header `Idempotency-Key` untuk endpoint posting dan pembayaran (penting untuk kasir & simulator) |
| Performa target | Halaman daftar < 500 ms (p95) untuk 100 rb baris. Scan kasir < 150 ms |
| Background job | Outbox worker + scheduler sederhana (`@nestjs/schedule`) untuk reorder harian dan status jatuh tempo |
