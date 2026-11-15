-- Per trip: drops delivered on the trip date, rejected, partial, cost per rupiah delivered.
with stops as (
  select trip_id, trip_no, trip_date, driver_id, count(*) filter (where kind = 'DELIVERY') as drops,
         count(*) filter (where kind = 'DELIVERY' and stop_status in ('DONE', 'PARTIAL') and confirmed_date <= trip_date) as on_time,
         count(*) filter (where kind = 'DELIVERY' and stop_status = 'REJECTED') as rejected,
         count(*) filter (where kind = 'DELIVERY' and stop_status = 'PARTIAL') as partial
  from {{ ref('stg_trip_stops') }} group by 1, 2, 3, 4
), cost as (
  select trip_id, sum(amount) filter (where status <> 'REJECTED') as cost from {{ source('distribution', 'trip_expenses') }} group by 1
), value as (
  select s.trip_id, sum(i.subtotal) as delivered_value from {{ ref('stg_trip_stops') }} s join {{ source('sales', 'sales_invoices') }} i on i.delivery_id = s.doc_id group by 1
)
select s.*, e.name as driver_name, coalesce(c.cost, 0) as cost, coalesce(v.delivered_value, 0) as delivered_value,
       case when coalesce(v.delivered_value, 0) > 0 then round(100 * coalesce(c.cost, 0) / v.delivered_value, 2) end as cost_pct
from stops s left join cost c on c.trip_id = s.trip_id left join value v on v.trip_id = s.trip_id left join {{ source('core', 'employees') }} e on e.id = s.driver_id
where s.drops > 0
