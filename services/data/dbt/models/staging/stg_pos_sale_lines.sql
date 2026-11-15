-- One row per receipt line; amounts before VAT, cost at the moment of sale.
select l.id as line_id, s.id as sale_id, s.doc_no, s.sale_date, s.occurred_at, s.branch_id, s.warehouse_id, s.cashier_id, s.session_id,
       l.product_id, l.qty * l.factor as qty_base, l.amount as revenue, l.qty * l.factor * coalesce(l.unit_cost_base, 0) as cost,
       l.list_price * l.qty - l.amount as discount, l.is_bonus, l.weight_source
from {{ source('pos', 'sale_lines') }} l join {{ source('pos', 'sales') }} s on s.id = l.sale_id
