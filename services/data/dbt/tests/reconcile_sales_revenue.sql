-- mart_sales_daily revenue = invoice lines + receipt lines from the source (DP: rekonsiliasi).
with mart as (select coalesce(sum(revenue), 0) as v from {{ ref('mart_sales_daily') }}),
src as (
  select coalesce((select sum(amount) from {{ source('pos', 'sale_lines') }}), 0) + coalesce((select sum(amount) from {{ source('sales', 'sales_invoice_lines') }}), 0) as v
)
select mart.v, src.v from mart, src where abs(mart.v - src.v) > 1
