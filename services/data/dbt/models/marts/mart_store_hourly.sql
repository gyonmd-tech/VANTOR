select b.branch_code, extract(isodow from (s.occurred_at at time zone 'Asia/Jakarta'))::int as dow,
       extract(hour from (s.occurred_at at time zone 'Asia/Jakarta'))::int as hour,
       count(*) as receipts, sum(s.subtotal) as revenue, count(distinct s.sale_date) as days
from {{ ref('stg_pos_sales') }} s join {{ ref('stg_branches') }} b on b.branch_id = s.branch_id
group by 1, 2, 3
