{# Everything lives in the `analytics` schema (ADR-031). #}
{% macro generate_schema_name(custom_schema_name, node) -%}{{ target.schema }}{%- endmacro %}
