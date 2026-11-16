select l.id as line_id, i.id as invoice_id, i.doc_no, i.invoice_date, i.branch_id, i.customer_id, i.salesman_id, d.warehouse_id,
       l.product_id, l.qty * l.factor as qty_base, l.amount as revenue, l.qty * l.factor * coalesce(l.unit_cost_base, 0) as cost, l.is_bonus
from {{ source('sales', 'sales_invoice_lines') }} l
join {{ source('sales', 'sales_invoices') }} i on i.id = l.invoice_id
left join {{ source('sales', 'deliveries') }} d on d.id = i.delivery_id
