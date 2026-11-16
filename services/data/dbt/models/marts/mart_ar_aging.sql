with asof as (select greatest(current_date, max(doc_date)) as d from {{ ref('stg_ar_items') }})
select c.code as customer_code, c.name as customer_name, a.customer_id,
       sum(a.outstanding) filter (where asof.d <= a.due_date) as not_due,
       sum(a.outstanding) filter (where asof.d - a.due_date between 1 and 30) as d1_30,
       sum(a.outstanding) filter (where asof.d - a.due_date between 31 and 60) as d31_60,
       sum(a.outstanding) filter (where asof.d - a.due_date > 60) as over_60,
       sum(a.outstanding) as outstanding
from {{ ref('stg_ar_items') }} a cross join asof join {{ ref('stg_customers') }} c on c.customer_id = a.customer_id
where a.status = 'OPEN' and a.outstanding > 0
group by 1, 2, 3
