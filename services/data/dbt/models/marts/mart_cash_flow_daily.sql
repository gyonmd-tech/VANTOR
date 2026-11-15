-- Money in/out of every cash & bank account (journal lines on their ledger accounts).
select jl.entry_date as flow_date, ca.code as cash_account, ca.kind, sum(jl.debit) as cash_in, sum(jl.credit) as cash_out, sum(jl.debit - jl.credit) as net
from {{ source('accounting', 'journal_lines') }} jl join {{ source('accounting', 'cash_accounts') }} ca on ca.account_id = jl.account_id
group by 1, 2, 3
