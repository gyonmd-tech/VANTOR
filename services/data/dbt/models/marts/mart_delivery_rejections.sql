select trip_date, coalesce(nullif(trim(reason), ''), 'Tanpa alasan') as reason, count(*) as drops
from {{ ref('stg_trip_stops') }} where kind = 'DELIVERY' and stop_status in ('REJECTED', 'PARTIAL')
group by 1, 2
