-- Kantor 3D replay (spec m9a O5, ADR-033): what happened in the office, minute by minute.
-- One row per office event; kinds and fields follow OfficeEvent in @vantor/contracts. Codes,
-- document numbers and figures only — no names (OF-R03).
with br as (
  select b.id, b.company_id, b.code as branch_code, b.kind from {{ source('core', 'branches') }} b
),
ob as (
  select o.id::text as id, o.company_id, o.type, o.occurred_at, o.payload
  from {{ source('core', 'outbox_events') }} o
  where o.type in ('purchasing.GoodsReceived', 'distribution.TripDeparted', 'distribution.TripSettled', 'sales.SalesInvoicePosted')
     or (o.type in ('core.ApprovalRequested', 'core.ApprovalApproved') and o.payload -> 'summary' ->> 'docType' = 'PO')
),
docs as (
  select ob.id, ob.company_id,
         case ob.type
           when 'purchasing.GoodsReceived' then 'GR_POSTED'
           when 'distribution.TripDeparted' then 'TRIP_DEPARTED'
           when 'distribution.TripSettled' then 'TRIP_RETURNED'
           when 'sales.SalesInvoicePosted' then 'INVOICE_POSTED'
           when 'core.ApprovalRequested' then 'PO_SUBMITTED'
           else 'PO_APPROVED' end as kind,
         case ob.type
           when 'purchasing.GoodsReceived' then {{ office_at('ob.occurred_at', 'ob.id', 480, 420) }}
           when 'distribution.TripDeparted' then {{ office_at('ob.occurred_at', 'ob.id', 450, 150) }}
           when 'distribution.TripSettled' then {{ office_at('ob.occurred_at', 'ob.id', 840, 240) }}
           when 'sales.SalesInvoicePosted' then {{ office_at('ob.occurred_at', 'ob.id', 540, 420) }}
           when 'core.ApprovalRequested' then {{ office_at('ob.occurred_at', 'ob.id', 540, 150) }}
           else {{ office_at('ob.occurred_at', 'ob.id', 690, 180) }} end as at,
         br.branch_code,
         ob.payload -> 'aggregate' ->> 'documentNo' as doc_no,
         case ob.type
           when 'purchasing.GoodsReceived' then (ob.payload -> 'summary' ->> 'lines')::int
           when 'distribution.TripDeparted' then (ob.payload -> 'summary' ->> 'stops')::int
         end as n,
         case ob.type
           when 'purchasing.GoodsReceived' then (ob.payload -> 'summary' ->> 'value')::numeric(18, 2)
           when 'sales.SalesInvoicePosted' then (ob.payload -> 'summary' ->> 'total')::numeric(18, 2)
           when 'core.ApprovalRequested' then (ob.payload -> 'summary' ->> 'amount')::numeric(18, 2)
           when 'core.ApprovalApproved' then (ob.payload -> 'summary' ->> 'amount')::numeric(18, 2)
         end as amount
  from ob left join br on br.id::text = ob.payload ->> 'branchId'
),
store_hours as (
  select md5(s.company_id::text || s.branch_id::text || date_trunc('hour', {{ wib('s.occurred_at') }})::text) as id,
         s.company_id, 'STORE_SALES_HOUR' as kind,
         date_trunc('hour', {{ wib('s.occurred_at') }}) at time zone 'Asia/Jakarta' as at,
         br.branch_code, null::text as doc_no, count(*)::int as n, sum(s.total)::numeric(18, 2) as amount
  from {{ source('pos', 'sales') }} s join br on br.id = s.branch_id
  group by 1, 2, 4, 5
),
sessions as (
  select d.id::text as id, d.company_id, 'SESSION_CLOSED' as kind, {{ app_ts('d.closed_at') }} as at,
         br.branch_code, d.doc_no, coalesce(x.n, 0)::int as n, coalesce(x.total, 0)::numeric(18, 2) as amount
  from {{ source('pos', 'drawer_sessions') }} d
  join br on br.id = d.branch_id
  left join (select session_id, count(*) as n, sum(total) as total from {{ source('pos', 'sales') }} group by 1) x on x.session_id = d.id
  where d.status = 'CLOSED' and d.closed_at is not null
),
orders as (
  -- Orders carry a business date only (created_at is the wall clock): spread over the day.
  select o.id::text as id, o.company_id, 'SO_CREATED' as kind, {{ day_at('o.order_date', 'o.id', 480, 480) }} as at,
         br.branch_code, o.doc_no, null::int as n, o.total::numeric(18, 2) as amount
  from {{ source('sales', 'sales_orders') }} o join br on br.id = o.branch_id
  where o.status <> 'DRAFT'
),
-- Products under their minimum at the start of each day, per warehouse (balance after the last
-- day with movement holds until the next one).
moves as (
  select m.company_id, m.warehouse_id, m.product_id, {{ wib('m.occurred_at') }}::date as d, sum(m.qty_base) as q
  from {{ source('inventory', 'stock_movements') }} m group by 1, 2, 3, 4
),
bal as (
  select company_id, warehouse_id, product_id, d,
         sum(q) over (partition by warehouse_id, product_id order by d) as qty,
         lead(d) over (partition by warehouse_id, product_id order by d) as next_d
  from moves
),
low as (
  select b.company_id, b.warehouse_id, b.d as from_d, coalesce(b.next_d, (select max(d) from moves) + 1) as to_d
  from bal b join {{ source('inventory', 'reorder_rules') }} r on r.warehouse_id = b.warehouse_id and r.product_id = b.product_id
  where r.min_qty > 0 and b.qty < r.min_qty
),
days as (
  select generate_series((select min(d) from moves) + 1, (select max(d) from moves), interval '1 day')::date as day
),
below as (
  select md5(l.warehouse_id::text || days.day::text) as id, l.company_id, 'STOCK_BELOW_MIN' as kind,
         (days.day + time '07:00') at time zone 'Asia/Jakarta' as at,
         br.branch_code, null::text as doc_no, count(*)::int as n, null::numeric(18, 2) as amount
  from low l join days on days.day > l.from_d and days.day <= l.to_d
  join {{ source('core', 'warehouses') }} w on w.id = l.warehouse_id
  join br on br.id = w.branch_id
  group by 1, 2, 4, 5
)
select id, company_id, (at at time zone 'Asia/Jakarta')::date as event_date, at, kind, branch_code, doc_no, n, amount
from (
  select * from docs
  union all select * from store_hours
  union all select * from sessions
  union all select * from orders
  union all select * from below
) e
