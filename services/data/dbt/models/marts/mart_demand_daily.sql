-- Demand per product × warehouse × day (bonus goods excluded) — input of the forecast (D7).
select product_id, warehouse_id, sales_date, sum(qty_base) as qty_base
from {{ ref('int_sales_unified') }} where not is_bonus and warehouse_id is not null
group by 1, 2, 3
