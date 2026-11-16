select p.product_id, p.code, p.name, p.category_code, p.category_name,
       sum(u.revenue) as revenue, sum(u.cost) as cost, sum(u.revenue - u.cost) as margin,
       case when sum(u.revenue) > 0 then round(100 * sum(u.revenue - u.cost) / sum(u.revenue), 2) end as margin_pct,
       sum(u.qty_base) as qty_base
from {{ ref('int_sales_unified') }} u join {{ ref('stg_products') }} p on p.product_id = u.product_id
where not u.is_bonus
group by 1, 2, 3, 4, 5
