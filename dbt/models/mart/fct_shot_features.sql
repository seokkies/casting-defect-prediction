-- 학습용, 샷 1행. row_no·prod_date·shot_ts는 분할·정렬용 키이고 피처가 아니다
select
    row_no,
    prod_date,
    shot_ts,
    production_count,
    molten_capacity_missing,
{%- for c in process_columns() %}
    {{ c }},
    {{ c }}_roll_mean,
    {{ c }}_roll_std,
    {{ c }}_diff,
{%- endfor %}
    is_defect
from {{ ref('int_shot_rolling') }}
