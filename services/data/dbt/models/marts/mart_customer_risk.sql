-- Average days late per customer from how invoices were actually paid; a simple risk class.
with paid as (
  select a.customer_id, a.ar_item_id, a.due_date, max(r.receipt_date) as paid_on
  from {{ ref('stg_ar_items') }} a
  join {{ source('sales', 'receipt_allocations') }} ra on ra.ar_item_id = a.ar_item_id
  join {{ source('sales', 'customer_receipts') }} r on r.id = ra.receipt_id
  where a.kind = 'INVOICE' group by 1, 2, 3
), late as (
  select customer_id, avg(greatest(0, paid_on - due_date)) as avg_days_late, count(*) as invoices_paid from paid group by 1
)
select c.customer_id, c.code, c.name, c.credit_limit, coalesce(l.avg_days_late, 0) as avg_days_late, coalesce(l.invoices_paid, 0) as invoices_paid,
       coalesce(a.outstanding, 0) as outstanding,
       case when coalesce(l.avg_days_late, 0) > 21 then 'TINGGI' when coalesce(l.avg_days_late, 0) > 7 then 'SEDANG' else 'RENDAH' end as risk,
       case when coalesce(l.avg_days_late, 0) > 21 then round(c.credit_limit * 0.6, -6) when coalesce(l.avg_days_late, 0) <= 3 and coalesce(l.invoices_paid, 0) >= 6 then round(c.credit_limit * 1.2, -6) else c.credit_limit end as suggested_limit
from {{ ref('stg_customers') }} c left join late l on l.customer_id = c.customer_id left join {{ ref('mart_ar_aging') }} a on a.customer_id = c.customer_id
