-- Wholesale invoices and store receipts in one shape (spec m8 D4).
select 'TOKO' as channel, sale_date as sales_date, branch_id, warehouse_id, product_id, qty_base, revenue, cost, is_bonus, sale_id as doc_id
from {{ ref('stg_pos_sale_lines') }}
union all
select 'GROSIR', invoice_date, branch_id, warehouse_id, product_id, qty_base, revenue, cost, is_bonus, invoice_id
from {{ ref('stg_invoice_lines') }}
