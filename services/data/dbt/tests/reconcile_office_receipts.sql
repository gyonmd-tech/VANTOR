-- Kantor 3D replay: the hourly store counts add up to every receipt (spec m9a, test dbt).
with t as (select coalesce(sum(n), 0) as v from {{ ref('mart_office_timeline') }} where kind = 'STORE_SALES_HOUR'),
s as (select count(*) as v from {{ source('pos', 'sales') }})
select t.v, s.v from t, s where t.v <> s.v
