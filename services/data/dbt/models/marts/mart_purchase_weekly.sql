select date_trunc('week', o.order_date)::date as week, count(*) as orders, sum(o.total) as value
from {{ source('purchasing', 'purchase_orders') }} o where o.status not in ('DRAFT', 'CANCELLED')
group by 1
