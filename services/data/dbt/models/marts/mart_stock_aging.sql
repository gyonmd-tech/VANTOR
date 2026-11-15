-- Days since the last inbound movement (receipts, transfers in, opening) and since the last sale.
with last_in as (
  select product_id, warehouse_id, max(movement_date) as last_in from {{ ref('stg_stock_movements') }} where qty_base > 0 group by 1, 2
), last_out as (
  select product_id, warehouse_id, max(sales_date) as last_sale from {{ ref('mart_demand_daily') }} group by 1, 2
), today as (select max(movement_date) as d from {{ ref('stg_stock_movements') }})
select s.warehouse_code, s.code, s.name, s.product_id, s.warehouse_id, s.qty_on_hand, s.stock_value,
       today.d - i.last_in as days_since_in, today.d - o.last_sale as days_since_sale,
       case when today.d - i.last_in <= 30 then '0-30' when today.d - i.last_in <= 60 then '31-60' when today.d - i.last_in <= 90 then '61-90' else '>90' end as age_bucket,
       -- Never sold: count from when it arrived (new stock is not "dead").
       coalesce(today.d - o.last_sale, today.d - i.last_in, 0) > 90 as dead_stock,
       coalesce(today.d - o.last_sale, today.d - i.last_in, 0) > 60 as slow_moving
from {{ ref('mart_stock_position') }} s cross join today
left join last_in i on i.product_id = s.product_id and i.warehouse_id = s.warehouse_id
left join last_out o on o.product_id = s.product_id and o.warehouse_id = s.warehouse_id
where s.qty_on_hand > 0
