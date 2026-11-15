{#
  app_ts: a timestamp the API wrote. Rows written before the UTC-session fix (v0.9.0) sit
  `app_ts_fix_hours` early on a server whose default zone is not UTC (7 for Asia/Bangkok); pass
  --vars '{app_ts_fix_hours: 7}' for such a database. wib: the same, as WIB wall-clock time.
#}
{% macro app_ts(col) -%}
({{ col }} + interval '{{ var("app_ts_fix_hours", 0) }} hours')
{%- endmacro %}

{% macro wib(col) -%}
({{ app_ts(col) }} at time zone 'Asia/Jakarta')
{%- endmacro %}
