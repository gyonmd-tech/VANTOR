select s.id as stop_id, t.id as trip_id, t.doc_no as trip_no, t.trip_date, t.warehouse_id, t.driver_id, t.status as trip_status, s.kind, s.status as stop_status, s.reason, s.doc_id,
       (s.confirmed_at at time zone 'Asia/Jakarta')::date as confirmed_date
from {{ source('distribution', 'trip_stops') }} s join {{ source('distribution', 'trips') }} t on t.id = s.trip_id
