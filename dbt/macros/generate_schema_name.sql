{#- 스키마 이름을 staging/intermediate/mart 그대로 쓰고, ci 타깃이면 ci_를 붙인다(dbt 기본은 <타깃>_<이름>) -#}
{% macro generate_schema_name(custom_schema_name, node) -%}
    {%- set name = custom_schema_name or target.schema -%}
    {%- if target.name == 'ci' and not name.startswith('ci_') -%}ci_{%- endif -%}{{ name }}
{%- endmacro %}
