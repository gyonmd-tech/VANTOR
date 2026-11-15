select b.branch_code, s.sale_date, p.method, count(*) as payments, sum(p.amount) as amount
from {{ source('pos', 'sale_payments') }} p join {{ ref('stg_pos_sales') }} s on s.sale_id = p.sale_id join {{ ref('stg_branches') }} b on b.branch_id = s.branch_id
group by 1, 2, 3
