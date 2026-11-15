-- mart_stock_position quantities = the stock ledger (sum of movements) per product × warehouse.
with ledger as (select product_id, warehouse_id, sum(qty_base) as q from {{ source('inventory', 'stock_movements') }} group by 1, 2),
mart as (select product_id, warehouse_id, qty_on_hand as q from {{ ref('mart_stock_position') }})
select m.product_id, m.warehouse_id, m.q, l.q from mart m join ledger l using (product_id, warehouse_id) where abs(m.q - l.q) > 0.0001
