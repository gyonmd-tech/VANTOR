select p.id as customer_id, p.code, p.name, cp.customer_class, cp.credit_limit, cp.payment_term_days, cp.cod
from {{ source('core', 'partners') }} p join {{ source('core', 'customer_profiles') }} cp on cp.partner_id = p.id
