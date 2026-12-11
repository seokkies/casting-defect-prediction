-- 불량 샷 직전 5샷의 공정 변수(평균과 변화)는 양품 샷 직전 5샷과 얼마나 다른가 (학습 구간 prod_date < 2021-09-28만)
-- 창은 현재 샷을 뺀 직전 5행(row_no 순, ROWS BETWEEN 5 PRECEDING AND 1 PRECEDING)으로 int_shot_rolling과 같다.
-- 변화는 x(t-1) - x(t-5)다. 행이 한 줄씩 번갈아 다른 흐름처럼 바뀌는 날이 많아서(docs/problem_definition.md 6절)
-- 홀수 거리끼리(t-1, t-5) 빼야 같은 흐름 안의 변화가 된다. t-1 - t-2는 흐름 사이 차이를 잰다.
-- 직전 5행이 다 있는 샷만 쓴다(학습 구간 첫 5행 제외). 창은 학습 구간 안에서만 움직인다(시험 구간이 뒤에 있으므로).
-- 비교 열: *_defect / *_good 은 그 샷들의 평균, std_diff = (불량 - 양품) / 학습 구간 전체 표준편차.
-- current_std_diff는 현재 샷 값의 같은 차이다. 직전 창의 차이가 현재 값 차이에서 얼마나 이어지는지 견주려고 둔다.
-- *_after_5_good: 직전 5샷이 모두 양품인 샷끼리만 비교한 값. 불량이 연달아 나와(앞 샷 불량이면 다음 샷 불량 35.7%)
-- 직전 창 안에 불량 샷이 섞인 효과를 뺀 것이다.
-- 날짜 일관성: 불량이 5건 이상인 날짜마다 (불량 - 양품) 변화 평균 차이를 내고, 전체 차이와 부호가 같은 날짜 수를 센다.
-- 검정은 하지 않았다. 이웃한 샷끼리 묶여 있어서 샷을 독립으로 보는 표준오차는 쓰지 않는다.
with ordered as (
    select row_no, prod_date, is_defect,
           mold_temperature, facility_cycle_time, production_cycle_time, mechanical_strength, molten_capacity,
           injection_pressure, sleeve_temperature, top_temp1, top_temp2, top_temp3,
           bottom_temp1, bottom_temp2, bottom_temp3, biscuit_thickness, cooling_water_temp
    from mart.fct_shot_features
    where prod_date < date '2021-09-28'
),
long as (
    select o.row_no, o.prod_date, o.is_defect, v.variable, v.value
    from ordered o
    cross join lateral (values
        ('mold_temperature',      o.mold_temperature),
        ('facility_cycle_time',   o.facility_cycle_time),
        ('production_cycle_time', o.production_cycle_time),
        ('mechanical_strength',   o.mechanical_strength),
        ('molten_capacity',       o.molten_capacity),
        ('injection_pressure',    o.injection_pressure),
        ('sleeve_temperature',    o.sleeve_temperature),
        ('top_temp1',             o.top_temp1),
        ('top_temp2',             o.top_temp2),
        ('top_temp3',             o.top_temp3),
        ('bottom_temp1',          o.bottom_temp1),
        ('bottom_temp2',          o.bottom_temp2),
        ('bottom_temp3',          o.bottom_temp3),
        ('biscuit_thickness',     o.biscuit_thickness),
        ('cooling_water_temp',    o.cooling_water_temp)
    ) as v(variable, value)
),
windowed as (
    select
        variable, prod_date, is_defect, value,
        count(*)   over w5 as n_prev,
        sum(is_defect) over w5 as prev5_defects,
        avg(value) over w5 as prev5_mean,
        lag(value, 1) over o - lag(value, 5) over o as prev5_change
    from long
    window
        o  as (partition by variable order by row_no),
        w5 as (partition by variable order by row_no rows between 5 preceding and 1 preceding)
),
full_window as (
    select * from windowed where n_prev = 5
),
overall as (
    select
        variable,
        count(*) filter (where is_defect = 1)                    as n_defect,
        count(*) filter (where is_defect = 0)                    as n_good,
        (avg(value) filter (where is_defect = 1) - avg(value) filter (where is_defect = 0))
          / nullif(stddev_samp(value), 0)                        as current_std_diff,
        avg(prev5_mean)   filter (where is_defect = 1)           as prev5_mean_defect,
        avg(prev5_mean)   filter (where is_defect = 0)           as prev5_mean_good,
        stddev_samp(prev5_mean)                                  as prev5_mean_sd,
        avg(prev5_change) filter (where is_defect = 1)           as prev5_change_defect,
        avg(prev5_change) filter (where is_defect = 0)           as prev5_change_good,
        stddev_samp(prev5_change)                                as prev5_change_sd,
        count(*) filter (where is_defect = 1 and prev5_defects = 0) as n_defect_after_5_good,
        (avg(prev5_mean) filter (where is_defect = 1 and prev5_defects = 0)
          - avg(prev5_mean) filter (where is_defect = 0 and prev5_defects = 0))
          / nullif(stddev_samp(prev5_mean), 0)                   as prev5_mean_std_diff_after_5_good,
        (avg(prev5_change) filter (where is_defect = 1 and prev5_defects = 0)
          - avg(prev5_change) filter (where is_defect = 0 and prev5_defects = 0))
          / nullif(stddev_samp(prev5_change), 0)                 as prev5_change_std_diff_after_5_good
    from full_window
    group by variable
),
by_date as (
    select
        variable, prod_date,
        avg(prev5_change) filter (where is_defect = 1)
          - avg(prev5_change) filter (where is_defect = 0)       as change_diff
    from full_window
    group by variable, prod_date
    having count(*) filter (where is_defect = 1) >= 5
)
select
    o.variable,
    o.n_defect,
    o.n_good,
    o.current_std_diff,
    o.prev5_mean_defect,
    o.prev5_mean_good,
    (o.prev5_mean_defect - o.prev5_mean_good) / nullif(o.prev5_mean_sd, 0)       as prev5_mean_std_diff,
    o.prev5_change_defect,
    o.prev5_change_good,
    (o.prev5_change_defect - o.prev5_change_good) / nullif(o.prev5_change_sd, 0) as prev5_change_std_diff,
    o.n_defect_after_5_good,
    o.prev5_mean_std_diff_after_5_good,
    o.prev5_change_std_diff_after_5_good,
    count(d.change_diff)                                                          as change_dates,
    count(*) filter (where sign(d.change_diff) = sign(o.prev5_change_defect - o.prev5_change_good)
                       and d.change_diff <> 0)                                    as change_dates_same_sign
from overall o
left join by_date d using (variable)
group by o.variable, o.n_defect, o.n_good, o.current_std_diff, o.n_defect_after_5_good,
         o.prev5_mean_std_diff_after_5_good, o.prev5_change_std_diff_after_5_good, o.prev5_mean_defect, o.prev5_mean_good, o.prev5_mean_sd,
         o.prev5_change_defect, o.prev5_change_good, o.prev5_change_sd
order by abs((o.prev5_mean_defect - o.prev5_mean_good) / nullif(o.prev5_mean_sd, 0)) desc nulls last
