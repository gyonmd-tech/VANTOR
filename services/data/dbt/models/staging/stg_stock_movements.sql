select m.id as movement_id, m.product_id, m.warehouse_id, m.qty_base, m.unit_cost, m.movement_type, m.source_type, (m.occurred_at at time zone 'Asia/Jakarta')::date as movement_date, m.occurred_at
from {{ source('inventory', 'stock_movements') }} m
