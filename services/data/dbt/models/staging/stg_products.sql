select p.id as product_id, p.code, p.name, p.base_uom, c.code as category_code, c.name as category_name, p.is_active
from {{ source('core', 'products') }} p
left join {{ source('core', 'categories') }} c on c.id = p.category_id
