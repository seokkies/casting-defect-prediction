-- 롤링 피처(docs/decisions.md 롤링 창). 창은 현재 샷을 넣지 않는 직전 N행(row_no 순, PARTITION 없음).
-- avg·stddev_samp는 창 안의 NULL을 빼고 계산하고, 값이 없으면(표준편차는 둘보다 적으면) NULL이다.
-- 변화량은 x(t-1) - x(t-2)로 현재 샷 값이 들어가지 않는다.
{%- set n = var('rolling_n', 5) %}
select
    s.*
{%- for c in process_columns() %},
    avg({{ c }}) over w          as {{ c }}_roll_mean,
    stddev_samp({{ c }}) over w  as {{ c }}_roll_std,
    lag({{ c }}, 1) over o - lag({{ c }}, 2) over o as {{ c }}_diff
{%- endfor %}
from {{ ref('stg_shots') }} as s
window
    o as (order by row_no),
    w as (order by row_no rows between {{ n }} preceding and 1 preceding)
