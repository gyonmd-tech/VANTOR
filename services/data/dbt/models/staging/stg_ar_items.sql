select a.id as ar_item_id, a.customer_id, a.kind, a.doc_no, a.doc_date, a.due_date, a.amount, a.paid, a.amount - a.paid as outstanding, a.status, a.branch_id
from {{ source('sales', 'ar_items') }} a
