# 06 — Model Data

**Status:** Review · **Versi:** 1.0 · **Tanggal:** 2026-11-08 · **Pemilik:** DBA + Architect

> Entitas utama per modul, konvensi tabel, desain **stock ledger** dan **jurnal**, serta aturan posting akuntansi. Ini peta konseptual. Kolom detail ditetapkan di spek modul dan di skema Prisma saat implementasi.

---

## 1. Konvensi tabel

| Aturan | Contoh |
|---|---|
| Nama tabel: snake_case, jamak | `inventory.stock_movements` |
| Primary key | `id uuid` (v7) |
| Kolom wajib di tabel transaksi | `company_id`, `created_at`, `created_by`, `updated_at`, `updated_by`, `version` |
| Header dokumen | `document_no`, `document_date`, `status`, `branch_id`, `notes`, `source_document_type`, `source_document_id`, `posted_at`, `posted_by`, `cancelled_at`, `cancel_reason` |
| Baris dokumen | tabel `<dokumen>_lines` dengan `line_no`, `product_id`, `uom_id`, `qty`, `qty_base`, `unit_price`, `discount_amount`, `tax_amount`, `line_total` |
| Status | `text` + CHECK constraint (bukan enum Postgres, supaya mudah ditambah lewat migrasi) |
| Soft delete | **Tidak dipakai** untuk dokumen (pakai status `VOID`/`CANCELLED`). Master data memakai `is_active` |
| Foreign key lintas schema | Boleh ke `core` (master). Antar modul transaksi **tidak**, cukup simpan ID referensi tanpa FK |

## 2. Core

```mermaid
erDiagram
    COMPANY ||--o{ BRANCH : has
    BRANCH ||--o{ WAREHOUSE : has
    WAREHOUSE ||--o{ LOCATION : has
    USER }o--o{ ROLE : user_roles
    ROLE }o--o{ PERMISSION : role_permissions
    USER }o--o{ BRANCH : user_branch_access
    PRODUCT }o--|| CATEGORY : in
    PRODUCT }o--|| BRAND : of
    PRODUCT ||--o{ PRODUCT_UOM : "satuan & konversi"
    PRODUCT_UOM ||--o{ BARCODE : has
    PRICE_LIST ||--o{ PRICE_LIST_ITEM : has
    PRICE_LIST_ITEM }o--|| PRODUCT_UOM : for
    PARTNER ||--o| CUSTOMER_PROFILE : "jika pelanggan"
    PARTNER ||--o| SUPPLIER_PROFILE : "jika supplier"
    APPROVAL_RULE ||--o{ APPROVAL_REQUEST : generates
    APPROVAL_REQUEST ||--o{ APPROVAL_STEP : has
```

| Tabel | Catatan |
|---|---|
| `core.partners` | Satu tabel untuk supplier dan pelanggan (satu pihak bisa keduanya). Profil spesifik ada di tabel profil |
| `core.customer_profiles` | `price_list_id`, `credit_limit`, `payment_term_days`, `salesman_id`, `customer_class` (WARUNG/MINIMARKET/AGEN) |
| `core.product_uoms` | `uom_code`, `factor_to_base` (contoh DUS = 48), `is_base`, `is_purchase_default`, `is_sales_default` |
| `core.document_sequences` | `doc_type`, `branch_id`, `period` (YYYY-MM), `last_no`, `pattern` (contoh `{TYPE}/{BRANCH}/{YYYY}/{MM}/{SEQ:5}`) |
| `core.approval_rules` | `doc_type`, `condition` (JSON: field, operator, nilai), `approver_role`, `level` |
| `core.audit_log` | `entity`, `entity_id`, `action`, `before`/`after` (jsonb), `actor_id`, `ip`, `at` |
| `core.outbox_events` | `id`, `type`, `aggregate_id`, `payload` jsonb, `status`, `attempts`, `next_attempt_at`, `error` |
| `core.vehicles`, `core.employees` | Master armada & karyawan dasar (tanpa payroll) |

## 3. Inventory: desain stock ledger

Prinsip: **stok adalah hasil penjumlahan pergerakan.** Tabel saldo hanya cache yang selalu diperbarui dalam transaksi yang sama.

```mermaid
erDiagram
    STOCK_MOVEMENT }o--|| PRODUCT : of
    STOCK_MOVEMENT }o--|| LOCATION : at
    STOCK_MOVEMENT }o--o| BATCH : batch
    STOCK_BALANCE ||--|| PRODUCT : of
    STOCK_RESERVATION }o--|| PRODUCT : of
    BATCH }o--|| PRODUCT : of
    PRODUCT_COST ||--|| PRODUCT : of
```

| Tabel | Isi |
|---|---|
| `inventory.stock_movements` | **Append-only.** `product_id`, `location_id`, `batch_id`, `qty_base` (+/−), `unit_cost`, `movement_type` (GR, DO, POS, TRF_OUT, TRF_IN, ADJ, RET…), `source_document_type/id`, `occurred_at` |
| `inventory.stock_balances` | `product_id`, `location_id`, `batch_id`, `qty_on_hand`, `qty_reserved`, sehingga `qty_available = on_hand − reserved`. Kunci unik pada tiga kolom pertama |
| `inventory.batches` | `product_id`, `batch_no`, `expiry_date` |
| `inventory.product_costs` | `product_id`, `avg_cost`, `qty_total` (rata-rata bergerak per perusahaan) |
| `inventory.stock_reservations` | Reservasi per SO line: `qty_base`, `status` |
| `inventory.transfers` (+ lines) | Dokumen transfer. Ada lokasi virtual `IN_TRANSIT` per gudang tujuan |
| `inventory.stock_counts` (+ lines) | Snapshot qty sistem, qty fisik, selisih |
| `inventory.stock_adjustments` (+ lines) | Penyesuaian hasil opname / rusak / hilang |

**Invarian (wajib dites):**
1. `SUM(stock_movements.qty_base)` per (produk, lokasi, batch) = `stock_balances.qty_on_hand`.
2. `qty_on_hand` tidak pernah negatif (CHECK constraint, dengan pengecualian yang dikonfigurasi untuk POS, default tidak boleh).
3. Nilai persediaan (`SUM(qty × avg_cost)`) = saldo akun Persediaan di buku besar.

**Rumus rata-rata bergerak** (saat barang masuk dari pembelian):
`avg_baru = (qty_lama × avg_lama + qty_masuk × harga_masuk) / (qty_lama + qty_masuk)`.
Barang keluar memakai `avg_cost` saat itu. Retur penjualan masuk kembali dengan HPP aslinya.

## 4. Purchasing, Sales, Distribusi, POS

| Schema | Header | Baris | Catatan penting |
|---|---|---|---|
| `purchasing` | `purchase_requests`, `purchase_orders`, `goods_receipts`, `supplier_invoices`, `purchase_returns` | `*_lines` | `po_lines.qty_received` diperbarui oleh GR. Invoice menyimpan `matched_gr_line_id` untuk 3-way match |
| `sales` | `sales_orders`, `sales_invoices`, `customer_receipts`, `sales_returns` | `*_lines`, `receipt_allocations` | Satu pelunasan bisa dialokasikan ke banyak faktur |
| `distribution` | `pick_lists`, `delivery_orders`, `trips` | `pick_list_lines`, `delivery_order_lines`, `trip_stops` | `trip_stops` menyimpan urutan, waktu tiba, `pod_photo_url`, `received_by`, `status` |
| `pos` | `terminals`, `shifts`, `pos_sales`, `pos_returns`, `cash_deposits` | `pos_sale_lines`, `pos_payments`, `shift_cash_counts` | `pos_payments` mendukung pembayaran campuran |

## 5. Akuntansi & aturan posting

```mermaid
erDiagram
    ACCOUNT ||--o{ ACCOUNT : parent
    JOURNAL_ENTRY ||--|{ JOURNAL_LINE : has
    JOURNAL_LINE }o--|| ACCOUNT : posts_to
    FISCAL_PERIOD ||--o{ JOURNAL_ENTRY : in
    POSTING_RULE }o--|| ACCOUNT : uses
```

| Tabel | Isi |
|---|---|
| `accounting.accounts` | COA berjenjang: `code` (contoh `1-1300`), `name`, `type` (ASSET/LIABILITY/EQUITY/REVENUE/EXPENSE), `normal_balance`, `is_postable` |
| `accounting.account_mappings` | Akun default per kunci: `INVENTORY`, `GRNI`, `AP`, `AR`, `SALES_WHOLESALE`, `SALES_RETAIL`, `COGS`, `VAT_IN`, `VAT_OUT`, `CASH_STORE:<branch>`, `BANK:<id>`, `STOCK_VARIANCE`, `CASH_VARIANCE`, `PRICE_VARIANCE` |
| `accounting.journal_entries` | `entry_no`, `entry_date`, `period_id`, `source_type`, `source_id`, `source_event_id` (UNIQUE, untuk idempotensi), `description`, `status` (POSTED/REVERSED), `reversal_of_id` |
| `accounting.journal_lines` | `account_id`, `debit`, `credit`, `branch_id`, `partner_id`, `memo` |
| `accounting.fiscal_periods` | `year`, `month`, `status` (OPEN/CLOSED) |
| `accounting.ap_items` / `ar_items` | Sub-ledger utang/piutang per dokumen: `amount`, `paid`, `due_date`, sebagai dasar laporan umur |

**Invarian:** setiap `journal_entry`: `SUM(debit) = SUM(credit)` (dicek di domain **dan** dengan constraint trigger saat commit).

### Bagan akun awal (ringkas)

| Kode | Nama | Kode | Nama |
|---|---|---|---|
| 1-1100 | Kas Toko (per toko) | 2-1100 | Utang Usaha |
| 1-1150 | Kas Dalam Perjalanan Kasir | 2-1150 | Utang Belum Ditagih (GRNI) |
| 1-1200 | Bank | 2-1300 | PPN Keluaran |
| 1-1300 | Piutang Usaha | 3-1000 | Modal |
| 1-1350 | Piutang EDC/QRIS | 3-2000 | Laba Ditahan |
| 1-1400 | Persediaan Barang Dagang | 4-1100 | Penjualan Grosir |
| 1-1500 | PPN Masukan | 4-1200 | Penjualan Retail |
| 1-2000 | Aset Tetap | 4-1900 | Retur & Potongan Penjualan |
| 5-1000 | Harga Pokok Penjualan | 6-xxxx | Beban operasional |
| 5-1100 | Selisih Harga Beli | 6-9100 | Beban Selisih Persediaan |
| | | 6-9200 | Beban Selisih Kas |

## 6. Indeks awal yang wajib

| Tabel | Indeks | Untuk |
|---|---|---|
| `stock_movements` | (`product_id`, `location_id`, `occurred_at`) | Kartu stok |
| `stock_balances` | UNIQUE (`product_id`, `location_id`, `batch_id`) | Posting & cek stok |
| semua header dokumen | (`company_id`, `status`, `document_date` DESC), UNIQUE (`company_id`, `document_no`) | Daftar dokumen |
| `journal_lines` | (`account_id`, `entry_date`) via join / kolom denormalisasi `entry_date` | Buku besar |
| `ar_items` / `ap_items` | (`partner_id`, `due_date`) WHERE `paid < amount` (partial index) | Umur piutang/utang |
| `barcodes` | UNIQUE (`code`) | Scan kasir |
| `outbox_events` | (`status`, `next_attempt_at`) WHERE `status = 'PENDING'` | Worker |

## 7. Migrasi

- Prisma Migrate. Setiap migrasi **maju saja** (tidak ada down di produksi). Perubahan yang merusak dikerjakan bertahap (expand → migrate → contract).
- Data referensi (COA, satuan, peran default) memakai **seed yang idempoten**.
- Data dummy **bukan** seed: data dummy dibuat oleh simulator Python lewat API (lihat [10](10-platform-data-python.md)).
