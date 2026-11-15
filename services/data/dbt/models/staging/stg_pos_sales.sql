select s.id as sale_id, s.doc_no, s.sale_date, s.occurred_at, s.branch_id, s.cashier_id, s.session_id, s.total, s.subtotal, s.discount_amount, s.credit_amount, s.offline
from {{ source('pos', 'sales') }} s
