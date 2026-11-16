-- ABC by revenue share over the last 365 days; XYZ by the coefficient of variation of weekly demand.
with rev as (
  select product_id, sum(revenue) as revenue from {{ ref('int_sales_unified') }}
  where sales_date > (select max(sales_date) from {{ ref('int_sales_unified') }}) - 365 and not is_bonus group by 1
), ranked as (
  select product_id, revenue, sum(revenue) over (order by revenue desc rows unbounded preceding) / nullif(sum(revenue) over (), 0) as cum_share from rev
), weekly as (
  select product_id, date_trunc('week', sales_date) as wk, sum(qty_base) as qty from {{ ref('int_sales_unified') }} group by 1, 2
), cv as (
  select product_id, stddev_pop(qty) / nullif(avg(qty), 0) as cv from weekly group by 1
)
select p.product_id, p.code, p.name, r.revenue, r.cum_share,
       case when r.cum_share <= 0.8 then 'A' when r.cum_share <= 0.95 then 'B' else 'C' end as abc,
       case when cv.cv < 0.5 then 'X' when cv.cv < 1.0 then 'Y' else 'Z' end as xyz, cv.cv
from ranked r join {{ ref('stg_products') }} p on p.product_id = r.product_id left join cv on cv.product_id = r.product_id
