select w.id as warehouse_id, w.code as warehouse_code, w.name as warehouse_name, w.branch_id, b.code as branch_code, b.kind as branch_kind
from {{ source('core', 'warehouses') }} w join {{ source('core', 'branches') }} b on b.id = w.branch_id
