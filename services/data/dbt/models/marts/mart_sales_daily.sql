select u.sales_date, u.channel, b.branch_code, b.branch_name,
       sum(u.revenue) as revenue, sum(u.cost) as cost, sum(u.revenue - u.cost) as margin,
       count(distinct u.doc_id) as documents, sum(u.qty_base) as qty_base
from {{ ref('int_sales_unified') }} u join {{ ref('stg_branches') }} b on b.branch_id = u.branch_id
group by 1, 2, 3, 4
