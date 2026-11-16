select b.id as branch_id, b.code as branch_code, b.name as branch_name, b.kind from {{ source('core', 'branches') }} b
