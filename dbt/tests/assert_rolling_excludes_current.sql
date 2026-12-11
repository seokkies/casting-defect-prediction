-- 롤링 평균을 창 정의(현재 샷 제외, 직전 N행, NULL 제외)대로 자기 조인으로 다시 계산해 int_shot_rolling과 비교한다.
-- 걸리는 행: 값이 다르거나, 앞 샷이 없는 첫 행에 값이 있는 경우(현재 샷이 들어갔다는 뜻)
{%- set n = var('rolling_n', 5) %}
with s as (
    select row_number() over (order by row_no) as rn, *
    from {{ ref('stg_shots') }}
),
expected as (
    select
        cur.row_no
    {%- for c in process_columns() %},
        avg(prev.{{ c }}) as {{ c }}
    {%- endfor %}
    from s as cur
    cross join generate_series(1, {{ n }}) as k
    -- 등호 조인으로 써야 해시 조인이 된다(between 범위 조인은 7만 행 x 7만 행 중첩 루프)
    left join s as prev
        on prev.rn = cur.rn - k
    group by cur.row_no
)
select r.row_no, 'mismatch' as problem
from {{ ref('int_shot_rolling') }} as r
join expected as e using (row_no)
where false
{%- for c in process_columns() %}
    or round(r.{{ c }}_roll_mean::numeric, 6) is distinct from round(e.{{ c }}::numeric, 6)
{%- endfor %}
union all
select row_no, 'first_row_has_value'
from {{ ref('int_shot_rolling') }}
where row_no = (select min(row_no) from {{ ref('stg_shots') }})
  and coalesce({% for c in process_columns() %}{{ c }}_roll_mean{{ ", " if not loop.last }}{% endfor %}) is not null
