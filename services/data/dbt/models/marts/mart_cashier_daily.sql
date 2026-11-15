-- Per cashier per day with z-scores against all cashier-days (spec m8: anomali kasir).
with base as (
  select ds.cashier_id, (ds.opened_at at time zone 'Asia/Jakarta')::date as work_date, ds.branch_id,
         count(distinct s.sale_id) as receipts, coalesce(sum(s.subtotal), 0) as revenue
  from {{ source('pos', 'drawer_sessions') }} ds left join {{ ref('stg_pos_sales') }} s on s.session_id = ds.id
  group by 1, 2, 3
), v as (
  select cashier_id, (occurred_at at time zone 'Asia/Jakarta')::date as work_date, count(*) filter (where kind <> 'CART') as voids, count(*) filter (where kind = 'CART') as cart_cancels
  from {{ source('pos', 'voids') }} group by 1, 2
), sess as (
  select cashier_id, (opened_at at time zone 'Asia/Jakarta')::date as work_date, sum(coalesce(variance, 0)) as variance from {{ source('pos', 'drawer_sessions') }} group by 1, 2
), j as (
  select b.cashier_id, b.work_date, b.branch_id, b.receipts, b.revenue, coalesce(v.voids, 0) as voids, coalesce(v.cart_cancels, 0) as cart_cancels, coalesce(se.variance, 0) as variance
  from base b left join v on v.cashier_id = b.cashier_id and v.work_date = b.work_date left join sess se on se.cashier_id = b.cashier_id and se.work_date = b.work_date
)
select j.*, u.full_name as cashier_name, br.branch_code,
       (j.voids - avg(j.voids) over ()) / nullif(stddev_pop(j.voids) over (), 0) as z_voids,
       (abs(j.variance) - avg(abs(j.variance)) over ()) / nullif(stddev_pop(abs(j.variance)) over (), 0) as z_variance
from j join {{ source('core', 'users') }} u on u.id = j.cashier_id join {{ ref('stg_branches') }} br on br.branch_id = j.branch_id
