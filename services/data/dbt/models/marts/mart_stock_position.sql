with bal as (
  select product_id, warehouse_id, sum(qty_on_hand) as qty_on_hand from {{ source('inventory', 'stock_balances') }} group by 1, 2
), demand as (
  select product_id, warehouse_id, sum(qty_base) / 30.0 as daily from {{ ref('mart_demand_daily') }}
  where sales_date > (select max(sales_date) from {{ ref('mart_demand_daily') }}) - 30 group by 1, 2
)
select w.warehouse_code, w.branch_code, p.code, p.name, b.product_id, b.warehouse_id, b.qty_on_hand,
       b.qty_on_hand * coalesce(c.avg_cost, 0) as stock_value, d.daily as daily_demand,
       case when d.daily > 0 then round(b.qty_on_hand / d.daily, 1) end as days_of_supply
from bal b join {{ ref('stg_warehouses') }} w on w.warehouse_id = b.warehouse_id
join {{ ref('stg_products') }} p on p.product_id = b.product_id
left join {{ source('inventory', 'product_costs') }} c on c.product_id = b.product_id
left join demand d on d.product_id = b.product_id and d.warehouse_id = b.warehouse_id
