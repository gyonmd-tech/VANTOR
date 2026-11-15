{#
  Time helpers for the office timeline (spec m9a O5).

  app_ts: a timestamp the app wrote. Rows written before the UTC-session fix (2026-11-16) sit
  `app_ts_fix_hours` early (7 on a server whose default zone is Asia/Bangkok); pass
  --vars '{app_ts_fix_hours: 7}' for such a database (the second full run of vantor_demo).

  office_at: when the event "happened" in the office. The simulator dates documents only — they all
  carry 10:00:00 WIB exactly — so such rows are spread over the working hours of their kind
  (start_min after midnight WIB, span_min long), stably per id. Real rows keep their own time.
#}
{% macro app_ts(col) -%}
({{ col }} + interval '{{ var("app_ts_fix_hours", 0) }} hours')
{%- endmacro %}

{% macro wib(col) -%}
({{ app_ts(col) }} at time zone 'Asia/Jakarta')
{%- endmacro %}

{% macro stable_minute(id_col, span_min) -%}
(('x' || substr(md5({{ id_col }}::text), 1, 7))::bit(28)::int % {{ span_min }})
{%- endmacro %}

{% macro office_at(ts_col, id_col, start_min, span_min) -%}
case when {{ wib(ts_col) }}::time = time '10:00:00'
     then ({{ wib(ts_col) }}::date + make_interval(mins => {{ start_min }} + {{ stable_minute(id_col, span_min) }})) at time zone 'Asia/Jakarta'
     else {{ app_ts(ts_col) }} end
{%- endmacro %}

{% macro day_at(date_col, id_col, start_min, span_min) -%}
(({{ date_col }})::date + make_interval(mins => {{ start_min }} + {{ stable_minute(id_col, span_min) }})) at time zone 'Asia/Jakarta'
{%- endmacro %}
