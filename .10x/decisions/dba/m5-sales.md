# DBA — M5 (2026-11-11)
- Migrasi `20261111090000_m5_sales`: schema `sales` (12 tabel), `core.promotions`, `core.customer_profiles.salesman_id`, `accounting.cash_accounts.owner_user_id`.
- CHECK `stock_balances_reserved_range`: 0 ≤ qty_reserved ≤ max(qty_on_hand, 0).
- Indeks: `sales_orders (company_id, status, order_date)`, `(customer_id, status)`; `ar_items (company_id, status, due_date)`, `(customer_id, status)`, UNIQUE `(kind, source_id)`; `customer_receipts (collector_id, deposit_id)`; `sales_invoices.delivery_id` UNIQUE (satu faktur per surat jalan).
- Kunci: SO `FOR UPDATE` sebelum saldo stok; `ar_items` dikunci per pelanggan saat pelunasan; baris faktur dikunci saat retur.
